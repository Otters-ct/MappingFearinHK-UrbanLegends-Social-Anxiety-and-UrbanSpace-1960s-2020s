#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
convert_excel.py — 把原始編碼 Excel 轉成網站讀取的 JSON。

產出：
    data/legends.json    （來源：工作表「1-分类表」）
    data/summary.json    （來源：工作表「2-分类汇总」）
    data/codebook.json   （來源：工作表「3-编码手册」）
    data/images.json     （掃描 images/ 得到的檔名清單；可選）

用法：
    python scripts/convert_excel.py
    python scripts/convert_excel.py --input "data/香港都市传说编码（合并版）.xlsx" --outdir data

需求：
    pip install openpyxl

設計原則：
    1. 不改動、不重排、不刪除原始 13 欄；新欄位只在 JSON 輸出時追加（若 Excel 已有則沿用）。
    2. 年代（era）依 README 所述的固定規則推導，不自由發揮。
    3. 座標採三層回退：Excel 的 lat/lon → 18 區質心 → 同區多點以「確定性位移」散開。
    4. 前端只讀 JSON，不解析 xlsx；更新 Excel 後重跑本腳本即可。
"""

import argparse
import hashlib
import json
import math
import re
import sys
from pathlib import Path

try:
    from openpyxl import load_workbook
except ImportError:  # pragma: no cover
    sys.exit("缺少 openpyxl，請先執行：pip install openpyxl")

SHEET_ENTRIES = "1-分类表"
SHEET_SUMMARY = "2-分类汇总"
SHEET_CODEBOOK = "3-编码手册"

# 原始欄位（順序固定，勿改名）
BASE_FIELDS = [
    "title", "Chinese_Title", "Location", "District", "period", "type",
    "summary", "key_Elements", "Sources", "Uncertainty", "Real_Basis",
    "Notes", "Status",
]

# 需要「若無則自動補空」的新欄位
NEW_FIELDS = [
    "era", "era_ongoing", "lat", "lon",
    "Title_TC", "Title_SC", "Title_EN",
    "Summary_TC", "Summary_SC", "Summary_EN",
    "Society_TC", "Society_SC", "Society_EN",
    "image_hist", "image_recon",
]

SPACE_TYPES = ["Public Housing", "MTR", "School", "Tunnel", "Hospital", "Old District", "Village", "Other"]
THREAT_TYPES = ["Female Ghost", "Child", "Elderly", "Foreigner", "Unknown", "Other"]
ANXIETY_TYPES = ["Housing", "Identity", "Gender", "Class", "History", "Epidemic", "Other"]

ERA_ORDER = ["pre1970s", "1970s-80s", "1990s", "2000s", "post2010s"]
ONGOING_TOKENS = ("ongoing", "onwards", "traditional", "present")

# 香港 18 區質心（區級精度回退）
DISTRICT_CENTROIDS = {
    "Central & Western": (22.2820, 114.1470),
    "Wan Chai": (22.2770, 114.1730),
    "Eastern": (22.2840, 114.2250),
    "Southern": (22.2450, 114.1600),
    "Yau Tsim Mong": (22.3120, 114.1690),
    "Sham Shui Po": (22.3300, 114.1620),
    "Kowloon City": (22.3280, 114.1910),
    "Wong Tai Sin": (22.3420, 114.1960),
    "Kwun Tong": (22.3170, 114.2210),
    "Kwai Tsing": (22.3560, 114.1300),
    "Tsuen Wan": (22.3710, 114.1150),
    "Tuen Mun": (22.3910, 113.9770),
    "Yuen Long": (22.4450, 114.0330),
    "North": (22.4970, 114.1370),
    "Tai Po": (22.4510, 114.1680),
    "Sha Tin": (22.3830, 114.1900),
    "Sai Kung": (22.3820, 114.2710),
    "Islands": (22.2610, 113.9500),
}
UNLOCATED_DISTRICTS = ("Unspecified", "Multiple / Unspecified")

WARNINGS = []


def warn(msg):
    WARNINGS.append(msg)


def clean(value):
    if value is None:
        return ""
    s = str(value).strip()
    if s in ("undefined", "null", "NaN", "None"):
        return ""
    return s


def norm_controlled(value, allowed):
    v = clean(value)
    for a in allowed:
        if a.lower() == v.lower():
            return a
    if v:
        warn(f"type 欄位值無法辨識，歸入 Other：{v!r}")
    return "Other"


def parse_type(value):
    """解析 'Space=…; Threat=…; Anxiety=…'，容忍空格與大小寫。"""
    space = threat = anxiety = "Other"
    for part in clean(value).split(";"):
        if "=" not in part:
            continue
        key, _, val = part.partition("=")
        key = key.strip().lower()
        if key == "space":
            space = norm_controlled(val, SPACE_TYPES)
        elif key == "threat":
            threat = norm_controlled(val, THREAT_TYPES)
        elif key == "anxiety":
            anxiety = norm_controlled(val, ANXIETY_TYPES)
    return space, threat, anxiety


def bucket(year):
    if year < 1970:
        return "pre1970s"
    if year < 1990:
        return "1970s-80s"
    if year < 2000:
        return "1990s"
    if year < 2010:
        return "2000s"
    return "post2010s"


def era_from_period(period):
    """依固定規則推導 (era 字串, era_ongoing)。"""
    p = clean(period)
    low = p.lower()
    if any(tok in low for tok in ONGOING_TOKENS):
        return "", 1

    idxs = set()
    for m in re.finditer(r"\b(1[89]\d{2}|20\d{2})\b", low):
        idxs.add(ERA_ORDER.index(bucket(int(m.group(1)))))
    for m in re.finditer(r"\b(1[89]\d0|20\d0)s\b", low):
        idxs.add(ERA_ORDER.index(bucket(int(m.group(1)))))
    if not idxs:
        return "", 0
    idxs = sorted(idxs)
    span = idxs[-1] - idxs[0] + 1
    if len(idxs) >= 3 or span >= 3:
        return "", 1
    return ",".join(ERA_ORDER[i] for i in idxs), 0


def det_hash(text):
    """確定性雜湊：同樣輸入永遠得同樣值。"""
    return int(hashlib.md5(text.encode("utf-8")).hexdigest(), 16) % (10 ** 9)


def read_sheet_rows(ws):
    rows = []
    for row in ws.iter_rows(values_only=True):
        rows.append([clean(c) for c in row])
    return rows


def sheet_to_dicts(ws):
    rows = read_sheet_rows(ws)
    if not rows:
        return []
    header = rows[0]
    out = []
    for r in rows[1:]:
        if not any(c for c in r):
            continue
        d = {}
        for i, key in enumerate(header):
            d[key] = r[i] if i < len(r) else ""
        out.append(d)
    return out


def build_legends(ws, image_files):
    raw = sheet_to_dicts(ws)
    missing_cols = [c for c in NEW_FIELDS if raw and c not in raw[0]]
    legends = []
    for i, row in enumerate(raw, start=1):
        space, threat, anxiety = parse_type(row.get("type"))
        era, ongoing = era_from_period(row.get("period"))
        district = clean(row.get("District"))
        locatable = district not in UNLOCATED_DISTRICTS

        entry = {"index": i}
        for f in BASE_FIELDS:
            entry[f] = clean(row.get(f))
        entry.update({
            "space": space, "threat": threat, "anxiety": anxiety,
            "era": clean(row.get("era")) or era,
            "era_ongoing": 1 if ongoing else 0,
            "locatable": locatable,
            "lat": None, "lon": None,
        })
        # 允許 Excel 直接提供新欄位內容（未提供則留空）
        for f in NEW_FIELDS:
            if f in ("era", "era_ongoing", "lat", "lon"):
                continue
            entry[f] = clean(row.get(f))
        legends.append(entry)

    # 座標：lat/lon → 區質心 → 同區確定性位移
    groups = {}
    for e in legends:
        if not e["locatable"]:
            continue
        groups.setdefault(e["District"], []).append(e)
    for district, items in groups.items():
        centroid = DISTRICT_CENTROIDS.get(district)
        if centroid is None:
            warn(f"未知區份，無法定位：{district!r}")
            for e in items:
                e["locatable"] = False
            continue
        items.sort(key=lambda x: x["title"])
        n = len(items)
        for i, e in enumerate(items):
            if e["lat"] is not None and e["lon"] is not None:
                continue
            if n == 1:
                e["lat"], e["lon"] = centroid
            else:
                ang = math.radians((i * 137.508) + (det_hash(e["title"]) % 47))
                rad = 0.007 + 0.0025 * (i % 5)
                e["lat"] = round(centroid[0] + rad * math.cos(ang), 6)
                e["lon"] = round(centroid[1] + rad * math.sin(ang) / 0.924, 6)

    if missing_cols:
        warn("Excel 缺少以下新欄位（已自動補空，可自行在 Excel 右側新增填寫）：" + ", ".join(missing_cols))
    return legends


def build_summary(ws):
    rows = read_sheet_rows(ws)
    if not rows:
        return {"source": SHEET_SUMMARY, "total": 0, "dimensions": []}
    header = rows[0]
    idx = {name: header.index(name) for name in ("Dimension", "Value", "Count") if name in header}
    notes_idx = header.index("Notes") if "Notes" in header else None
    dims = {}
    total = 0
    for r in rows[1:]:
        if not any(c for c in r):
            continue
        dim = r[idx["Dimension"]] if "Dimension" in idx else ""
        val = r[idx["Value"]] if "Value" in idx else ""
        try:
            count = int(float(r[idx["Count"]] or 0))
        except (ValueError, TypeError):
            count = 0
        notes = r[notes_idx] if notes_idx is not None and notes_idx < len(r) else ""
        if dim == "Total":
            total = count
            continue
        dims.setdefault(dim, []).append({"value": val, "count": count, "notes": notes})
    order = ["Space Type", "Threat Entity", "Social Anxiety"]
    dimensions = [{"name": k, "items": dims[k]} for k in order if k in dims]
    for k in dims:
        if k not in order:
            dimensions.append({"name": k, "items": dims[k]})
    return {"source": SHEET_SUMMARY, "total": total, "dimensions": dimensions}


def build_codebook(ws):
    rows = read_sheet_rows(ws)
    if not rows:
        return {"source": SHEET_CODEBOOK, "fields": []}
    header = rows[0]
    fields = []
    for r in rows[1:]:
        if not any(c for c in r):
            continue
        rec = {}
        for i, key in enumerate(header):
            rec[key] = r[i] if i < len(r) else ""
        fields.append({
            "title": rec.get("title", ""),
            "description": rec.get("description", ""),
            "field_type": rec.get("type", ""),
            "allowed_values_notes": rec.get("allowed_values_notes", ""),
            "example": rec.get("example", ""),
        })
    return {"source": SHEET_CODEBOOK, "fields": fields}


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)


def main():
    ap = argparse.ArgumentParser(description="把編碼 Excel 轉成網站讀取的 JSON")
    ap.add_argument("--input", default="data/香港都市传说编码（合并版）.xlsx")
    ap.add_argument("--outdir", default="data")
    ap.add_argument("--images", default="images")
    args = ap.parse_args()

    src = Path(args.input)
    if not src.exists():
        # 容錯：若預設檔名不存在，於 data/ 中尋找唯一的 .xlsx
        cands = list(Path(args.outdir).glob("*.xlsx"))
        if len(cands) == 1:
            src = cands[0]
        else:
            sys.exit(f"找不到輸入檔：{args.input}")

    outdir = Path(args.outdir)
    img_dir = Path(args.images)
    image_files = sorted(
        p.name for p in img_dir.glob("*")
        if p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")
    ) if img_dir.exists() else []

    wb = load_workbook(src, data_only=True, read_only=True)
    for name in (SHEET_ENTRIES, SHEET_SUMMARY, SHEET_CODEBOOK):
        if name not in wb.sheetnames:
            sys.exit(f"Excel 缺少工作表：{name}（現有：{wb.sheetnames}）")

    legends = build_legends(wb[SHEET_ENTRIES], image_files)
    summary = build_summary(wb[SHEET_SUMMARY])
    codebook = build_codebook(wb[SHEET_CODEBOOK])

    write_json(outdir / "legends.json", {
        "meta": {
            "source": src.name,
            "sheet": SHEET_ENTRIES,
            "total": len(legends),
            "coordinatePrecision": "district",
        },
        "legends": legends,
    })
    write_json(outdir / "summary.json", summary)
    write_json(outdir / "codebook.json", codebook)
    write_json(outdir / "images.json", {
        "note": "images/ 資料夾的檔案清單（由 scripts/convert_excel.py 產生）。",
        "files": image_files,
    })

    # ---- 報告 ----
    located = [e for e in legends if e["locatable"]]
    unlocated = [e for e in legends if not e["locatable"]]
    ongoing = [e for e in legends if e["era_ongoing"] == 1]
    no_era = [e for e in legends if not e["era"] and e["era_ongoing"] != 1]
    no_coord = [e for e in legends if e["locatable"] and e["lat"] is None]

    print("=" * 56)
    print(f"來源：{src}")
    print(f"輸出：{outdir}/legends.json, summary.json, codebook.json, images.json")
    print("-" * 56)
    print(f"條目總數：{len(legends)} 筆")
    print(f"可定位：{len(located)} 筆；未能定位：{len(unlocated)} 筆（{', '.join(e['title'] for e in unlocated) or '無'}）")
    print(f"座標缺失（需區級回退）：{len(no_coord)} 筆")
    print(f"跨時代通用（era_ongoing=1）：{len(ongoing)} 筆")
    print(f"年代未分類（era 留空且非跨時代）：{len(no_era)} 筆")
    for era in ERA_ORDER:
        n = sum(1 for e in legends if era in (e["era"].split(",") if e["era"] else []))
        print(f"    {era:<11}: {n} 筆")
    print(f"圖片檔案：{len(image_files)} 個")
    if WARNINGS:
        print("-" * 56)
        print(f"警告（{len(WARNINGS)}）：")
        for w in WARNINGS:
            print("  ! " + w)
    print("=" * 56)


if __name__ == "__main__":
    main()

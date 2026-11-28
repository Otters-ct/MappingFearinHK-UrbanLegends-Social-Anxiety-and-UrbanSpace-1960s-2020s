# 香港都市傳說地圖：恐懼、空間與社會焦慮

一個**純前端靜態網站**（無需後端、資料庫或登入），把香港都市傳說整理成可互動的地圖，屬數位人文（Digital Humanities）專案。

- 繁體：香港都市傳說地圖：恐懼、空間與社會焦慮
- 简体：香港都市传说地图：恐惧、空间与社会焦虑
- English: Mapping Fear in Hong Kong: Urban Legends and Social Anxiety

技術：HTML + CSS + Vanilla JavaScript；地圖用 [Leaflet](https://leafletjs.com/)（CDN）；底圖用免 key 的 OpenStreetMap，並疊加香港地政總署 CSDI 舊測量圖 WMS 服務。

---

## 線上版本（Live Site）

- **網站（GitHub Pages）**：<https://otters-ct.github.io/MappingFearinHK-UrbanLegends-Social-Anxiety-and-UrbanSpace-1960s-2020s/>
- **原始碼倉庫**：<https://github.com/Otters-ct/MappingFearinHK-UrbanLegends-Social-Anxiety-and-UrbanSpace-1960s-2020s>

> 首次部署請到 GitHub 倉庫 → Settings → Pages → Source 選 `Deploy from a branch`，Branch 選 `main`、資料夾選 `/ (root)`，儲存後等 1–2 分鐘即會在上述網址上線。
>
> 本機自行啟動伺服器的步驟見下一節（線上版則不需要）。

---

## 一、啟動方式

瀏覽器基於安全理由，**不能**用 `file://` 直接開 `index.html`（會讀不到 JSON）。請用本機伺服器：

```bash
# 在專案根目錄執行（任一種即可）
python -m http.server 8000
# 或
python3 -m http.server 8000
```

再開啟 <http://localhost:8000/>。

> Windows 若 `python` 指向 Microsoft Store 的轉接程式，請先安裝 Python 並勾選「Add to PATH」。

---

## 二、資料夾結構

```
.
├── index.html            互動地圖主頁
├── about.html            關於本計畫（研究方法、編碼手冊、統計）
├── css/style.css
├── js/
│   ├── i18n.js           三語 UI 字典
│   ├── data.js           讀取 JSON、資料清洗、三語 fallback、工具函式
│   ├── map.js            Leaflet 初始化、標記、圖例
│   └── app.js            主邏輯：狀態管理、篩選、清單、詳情面板
├── data/
│   ├── 香港都市传说编码（合并版）.xlsx   原始編碼表（來源）
│   ├── legends.json      由腳本產出（網站讀取）
│   ├── summary.json      由腳本產出
│   ├── codebook.json     由腳本產出
│   └── images.json       由腳本產出（images/ 檔名清單）
├── images/               你的圖片放這裡（檔名見第五節）
├── scripts/convert_excel.py
└── README.md
```

---

## 三、更新 Excel 的流程

網站**不會**在執行時解析 xlsx；一切以 JSON 為準。更新資料時：

```bash
pip install openpyxl                      # 只需一次
python scripts/convert_excel.py           # 重新產生 data/*.json
```

腳本會印出轉換報告，例如：條目總數、可定位／未能定位筆數、座標缺失筆數、跨時代通用筆數、年代未分類筆數、各時代命中數，以及所有警告（缺欄位、缺座標、未知區份、`type` 無法解析等）。

可用參數：

```bash
python scripts/convert_excel.py --input "data/香港都市传说编码（合并版）.xlsx" --outdir data --images images
```

**不要**手動改 `data/legends.json` 等產出檔，重跑腳本會覆蓋。

---

## 四、新增欄位說明（在 Excel 中往原有 13 欄右側追加，勿改名、勿重排）

腳本採「若無此欄則自動補空」，所以你可以逐步填寫，未填的欄位前端會走 fallback。

| 新欄位 | 用途 | 留空時的行為 |
|---|---|---|
| `era` | 正規化年代代碼，值限定 `pre1970s` / `1970s-80s` / `1990s` / `2000s` / `post2010s`，**多值用逗號分隔** | 依 `period` 自動推導 |
| `era_ongoing` | `1` = 跨時代通用、無明確起源 | 依 `period` 自動判定 |
| `lat` / `lon` | 精確緯度、經度 | 用 18 區質心回退 + 確定性位移 |
| `Title_TC` / `Title_SC` / `Title_EN` | 三語標題（TC 可直接沿用 `Chinese_Title`） | 逐語 fallback |
| `Summary_TC` / `Summary_SC` / `Summary_EN` | 三語故事簡介 | 逐語 fallback，最後用英文原文並標「原文」 |
| `Society_TC` / `Society_SC` / `Society_EN` | 三語「當時香港社會問題／時代風氣」評述 | 由該條目 `anxiety` 標籤自動生成一句，標「自動歸納」 |
| `image_hist` | 「當時」歷史／重構照片檔名 | 顯示佔位圖 |
| `image_recon` | 「還原」照片檔名 | 若只有一張圖，該圖同時當兩者 |

### 年代分桶規則（`era` 推導，嚴格照做）

- `period` 為單一年份或單一十年（`1991`、`1981`、`1960s`）→ 落入該時代，`era_ongoing = 0`。
- `period` 為明確相鄰的兩個時代（`1990s–2000s`）→ `era` 填兩個代碼（逗號分隔），`era_ongoing = 0`。
- `period` 含 `ongoing` / `onwards` / `Traditional`，或跨度 ≥ 3 個時代（`1960s–2020s`）→ `era` 留空、`era_ongoing = 1`。
- 推導不到 → `era` 留空、`era_ongoing = 0`，前端歸入「未分類」。

依此規則，本語料目前的分布為：`pre1970s` 1 筆、`1970s-80s` 2 筆、`1990s` 2 筆、`2000s` 1 筆、`post2010s` 0 筆、**跨時代通用 42 筆**。因此預設畫面上只有 4 個時代標記；其餘 42 筆請開啟側欄「顯示跨時代通用傳說（42）」開關，會以半透明灰點＋虛線外圈疊加顯示。

---

## 五、圖片檔名規則

1. 把圖片放進 `images/`。
2. 在 Excel 的 `image_hist` / `image_recon` 填入**檔名**（含副檔名），例如 `wanchai_postman_1960s.jpg`。
3. 筆名匹配**大小寫不敏感**、且容許 `.jpg / .jpeg / .png / .webp` 互換；重跑 `convert_excel.py` 會掃描 `images/` 產生 `data/images.json` 索引。
4. 找不到檔案（或欄位為空）時，一律顯示統一佔位圖，**不會出現破圖或空白格**。

---

## 六、已知限制

- **座標為「區級精度」**：多數條目沒有精確經緯度，網站以香港 18 區區中心回退定位；同一區內多個標記以「確定性位移」（依標題雜湊）散開以便點擊，**僅供示意，不代表實際案發位置**。
- **條目性質混雜**：語料同時包含真實案件、媒體報導與未經證實的口頭傳說。每筆的「條目性質（Status）」與「可信度（Uncertainty）」已標示，請勿把傳聞當作事實。
- **三語內容不完整**：原始資料只有英文與繁體中文欄位，簡體與英文的 `Summary_*` / `Society_*` 多為空；前端只做已填內容的 fallback，**不會**在執行時機器翻譯。
- **`Unspecified` / `Multiple / Unspecified`** 的條目不入地圖主圖層，列於側欄「未能定位」清單。
- 需要網路連線載入 Leaflet、底圖與 Google Fonts（皆為免 key 服務）。

---

## 七、鍵盤與無障礙

- `Tab` 可巡覽時代按鈕、篩選、清單與地圖標記；`Enter`／`Space` 開啟資料卡。
- `Esc` 或點地圖空白處關閉資料卡。
- 圖例同時以顏色與文字標示，避免僅以顏色區分。
- 螢幕寬度 < 720px 時，資料卡改為底部抽屜（bottom sheet），可向下滑動關閉。

---

## 八、授權與聲明

資料內容一律沿用專案原始編碼表，網站未新增任何未見於原始資料的傳說、地名、來源或年份。版面與程式碼在人工指導下由 AI 協助生成。

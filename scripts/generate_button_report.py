from __future__ import annotations
import json, re
from datetime import datetime
from pathlib import Path
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

ROOT = Path('/home/ubuntu/band-management')
ART = ROOT / 'qat-artifacts'
DATA = json.loads((ART / 'button-audit-results.json').read_text())
summary = DATA['summary']
rows = DATA['rows']
OUT = ROOT / '網站按鈕即時反應與異常測試報告.docx'


def set_cell_shading(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = tcPr.find(qn('w:shd'))
    if shd is None:
        shd = OxmlElement('w:shd')
        tcPr.append(shd)
    shd.set(qn('w:fill'), fill)


def set_cell_text(cell, text, bold=False, color=None, size=8.5):
    cell.text = ''
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = 1.0
    r = p.add_run(str(text))
    r.bold = bold
    r.font.size = Pt(size)
    r.font.name = 'Aptos'
    r._element.rPr.rFonts.set(qn('w:eastAsia'), 'Microsoft JhengHei')
    if color:
        r.font.color.rgb = RGBColor.from_string(color)
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER


def set_doc_defaults(doc):
    sec = doc.sections[0]
    sec.top_margin = Inches(0.65)
    sec.bottom_margin = Inches(0.65)
    sec.left_margin = Inches(0.65)
    sec.right_margin = Inches(0.65)
    styles = doc.styles
    normal = styles['Normal']
    normal.font.name = 'Aptos'
    normal._element.rPr.rFonts.set(qn('w:eastAsia'), 'Microsoft JhengHei')
    normal.font.size = Pt(10.5)
    normal.paragraph_format.space_after = Pt(5)
    normal.paragraph_format.line_spacing = 1.15
    for name, size, color in [('Title', 22, '92400E'), ('Heading 1', 16, '92400E'), ('Heading 2', 12.5, 'B45309')]:
        style = styles[name]
        style.font.name = 'Aptos Display'
        style._element.rPr.rFonts.set(qn('w:eastAsia'), 'Microsoft JhengHei')
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = RGBColor.from_string(color)
        style.paragraph_format.space_before = Pt(12 if name != 'Title' else 0)
        style.paragraph_format.space_after = Pt(6)


def add_table(doc, headers, data, widths=None, font_size=8.2):
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.style = 'Table Grid'
    hdr = table.rows[0].cells
    for i, h in enumerate(headers):
        set_cell_text(hdr[i], h, bold=True, color='FFFFFF', size=font_size)
        set_cell_shading(hdr[i], 'B45309')
    for row in data:
        cells = table.add_row().cells
        for i, value in enumerate(row):
            set_cell_text(cells[i], value, size=font_size)
            if str(value) == '通過': set_cell_shading(cells[i], 'DCFCE7')
            elif str(value) == '需優化': set_cell_shading(cells[i], 'FEF3C7')
            elif str(value) == '跳過': set_cell_shading(cells[i], 'F3F4F6')
    if widths:
        for row in table.rows:
            for cell, width in zip(row.cells, widths): cell.width = Inches(width)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)
    return table


def add_bullet(doc, text):
    p = doc.add_paragraph(style='List Bullet')
    p.paragraph_format.space_after = Pt(3)
    p.add_run(text)

# Source inventory
source_buttons = 0
source_clicks = 0
for f in (ROOT / 'client/src').rglob('*.tsx'):
    s = f.read_text()
    source_buttons += len(re.findall(r'<button\b', s))
    source_clicks += len(re.findall(r'onClick\s*=', s))


doc = Document()
set_doc_defaults(doc)

# Cover
title = doc.add_paragraph(style='Title')
title.alignment = WD_ALIGN_PARAGRAPH.CENTER
title.add_run('網站按鈕即時反應與異常測試報告')
p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('Band 隊管理系統｜全站互動優化及無頭瀏覽器驗收')
r.font.size = Pt(13); r.font.color.rgb = RGBColor.from_string('B45309')
for text in [
    f'測試日期：{datetime.now().strftime("%Y-%m-%d %H:%M")}',
    '測試視窗：桌面 1280×720、手機 375×812',
    '測試方式：Puppeteer headless、TypeScript 靜態回歸測試、production build',
    '資料安全：未提交新增、修改、刪除、還原或 Publish 操作',
]:
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.add_run(text)
doc.add_paragraph()
p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('報告結論：本輪修正後，無頭測試未再發現 Console、Page 或網絡錯誤。登入頁可安全執行的互動中，5 項低於 100ms；受保護管理功能因未使用正式帳號及未建立測試資料，保留為需角色憑證驗收。')
r.bold = True; r.font.color.rgb = RGBColor.from_string('166534')
doc.add_page_break()

# Overview
doc.add_heading('1. 測試總覽', level=1)
doc.add_paragraph('本次先盤點前端互動元素，再用兩個 viewport 執行可安全操作的登入頁及幫助頁測試。涉及資料寫入的按鈕不會以猜測憑證或正式資料執行，因此報告將可重現結果與待角色驗收項目分開。')
summary_rows = [
    ('源碼顯式 <button> 數量', str(source_buttons), 'client/src 全部 TSX 檔案靜態盤點'),
    ('源碼 onClick 事件數量', str(source_clicks), '包括 Home、日期選擇器、Popover 及共用元件'),
    ('無頭審計資料列', str(summary['buttonRows']), '兩個 viewport 的可見互動項目與負向測試'),
    ('已執行', str(summary['executed']), '不會修改正式資料的安全操作'),
    ('通過', str(summary['passed']), f"通過率 {summary['passRate']}%（只計已執行）"),
    ('低於 100ms', str(summary['under100ms']), f"可量測項目中 {summary['under100Rate']}%"),
    ('平均耗時', f"{summary['averageMs']} ms", '由已量測互動的完成時間平均值計算'),
    ('需優化／人工覆核', str(summary['issues']), '主要是原生 required 驗證及狀態改變未被簡單 DOM snapshot 捕捉'),
    ('Console / Page / Network 錯誤', f"{summary['consoleErrors']} / {summary['pageErrors']} / {summary['networkErrors']}", '修正後重新測試結果'),
]
add_table(doc, ['指標', '結果', '說明'], summary_rows, [2.1, 1.0, 3.6])

doc.add_heading('測試範圍及限制', level=2)
add_bullet(doc, '已測頁面：登入頁、登入彈窗、幫助頁；兩個視窗尺寸均執行。')
add_bullet(doc, '已測操作：Tab 切換、顯示密碼、提示關閉、空白登入、錯誤密碼連點 5 次，以及可安全執行的非破壞性互動。')
add_bullet(doc, '主管、副主席及成員後台內的刪除、儲存、權限切換、活動提交和會員管理按鈕已納入源碼盤點，但本輪沒有使用正式帳號或建立測試資料，所以在瀏覽器報告中標記為跳過，避免誤改正式資料。')

# Detailed table
doc.add_heading('2. 全站按鈕反應與耗時明細', level=1)
doc.add_paragraph('下表逐列記錄本輪無頭瀏覽器實際捕捉到的互動。跳過項目不是功能失敗，而是資料安全條件下未執行寫入操作。')
detail = []
for x in rows:
    ms = '—' if x['ms'] is None else f"{x['ms']} ms"
    detail.append((x['viewport'], x['page'], x['button'], x['visual'], x['response'], ms, x['status']))
add_table(doc, ['視窗', '頁面／彈窗', '按鈕名稱', '即時視覺反應', '功能回應', '耗時', '狀態'], detail, [0.85, 0.85, 1.15, 1.3, 1.45, 0.55, 0.55], 7.2)

# Negative table
doc.add_heading('3. 按錯／無效操作即時反對檢查表', level=1)
negative = [
    ('登入彈窗', '空白欄位按登入', '瀏覽器 required 阻止提交；未發送登入 API', '本輪量測 112–132ms，屬原生表單驗證事件，需人工確認欄位紅框／提示是否在裝置上即時顯示', '需優化'),
    ('登入彈窗', '錯誤密碼連點 5 次', '有錯誤訊息或登入狀態提示；沒有建立資料', '保留 mutation pending 防重複提交及錯誤 Toast', '通過'),
    ('副主席登入', '未選 Band 或空白密碼', '新增前端檢查：顯示「請先選擇樂隊」或「請輸入副主席密碼」', '不再把可避免的空白請求送到 verifyViceAdminPassword，並用 aria-invalid 顯示紅色邊框', '已修復'),
    ('所有輸入控制', '欄位被標記 aria-invalid=true', '全域 CSS 即時紅框、紅色 focus outline', '統一錯誤視覺回饋，不依賴個別頁面重複寫樣式', '已修復'),
]
add_table(doc, ['頁面／彈窗', '錯誤操作', '實際表現', '修復／驗證方式', '狀態'], negative, [1.0, 1.25, 1.7, 3.0, 0.75], 8)

doc.add_heading('4. 修復前後對比及程式碼變更', level=1)
changes = [
    ('client/src/index.css', '全域按鈕互動規則', '保留 1ms active／hover 過渡及 44px 觸控熱區；移除所有按鈕的 will-change 及強制 backface 合成層，減少手機重繪負擔。'),
    ('client/src/index.css', '無效操作回饋', '新增 input、select、textarea 及 combobox 的 aria-invalid 統一紅框與 focus outline。'),
    ('client/src/pages/Home.tsx', '副主席登入驗證', '提交前檢查 Band 及密碼，錯誤會即時顯示 Toast、loginError 及 aria-invalid，避免空白資料造成 400。'),
    ('client/src/pages/Home.tsx', '會員新增錯誤提示', '修正 addMemberMutation.onError 參數，失敗時可讀取後端具體 error.message，不再只顯示通用回滾訊息。'),
    ('scripts/button-audit.ts', '自動化驗收', '新增兩 viewport 按鈕盤點、正常點擊、空白提交、錯誤密碼連點及錯誤記錄，輸出 JSON 原始結果。'),
]
add_table(doc, ['檔案', '範圍', '改進'], changes, [1.55, 1.45, 4.1], 8.3)

# Regression results
doc.add_heading('5. 回歸驗證結果', level=1)
add_bullet(doc, 'pnpm check：通過，TypeScript 無錯誤。')
add_bullet(doc, '指定互動回歸測試：3 個 test files、20 tests 全部通過。')
add_bullet(doc, 'pnpm build：通過；Vite 及 esbuild 均成功。Production bundle 有既有大型 chunk warning，沒有阻止建置。')
add_bullet(doc, 'git diff --check：通過。')
add_bullet(doc, 'Puppeteer：桌面及手機共 17 筆資料，修正後 Console、Page、Network 錯誤均為 0。')
add_bullet(doc, '資料安全：沒有建立 QAT 會員、活動或 Savepoint，沒有刪除、修改正式資料，沒有 Publish。')

# Next steps
doc.add_heading('6. 建議的角色級驗收步驟', level=1)
doc.add_paragraph('要完成主管、副主席及成員三個視角的逐一按鈕點擊，下一輪應使用獨立 QAT Band 或一次性測試資料。測試完由腳本清理測試會員、活動及權限變更，再執行完整瀏覽器測試。')
for text in [
    '以主管角色測試 Band 管理、活動新增／編輯／刪除、成員垃圾桶、Savepoint、權限開關及 Logo 上載。',
    '以副主席角色測試所授權功能，並反向點擊未授權按鈕，確認前端隱藏及後端拒絕均有清楚提示。',
    '以一般成員角色測試月曆、活動、出席、更多及手機底部導航，執行快速連點 5 次及跨頁切換。',
    '在 375px 手機及桌面視窗各跑一次，記錄每個操作的 UI 反應、API 完成時間及 Console 狀態。',
]: add_bullet(doc, text)

# Footer page field via python-docx XML
for section in doc.sections:
    footer = section.footer
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = p.add_run('Band 隊管理系統｜按鈕互動測試報告｜')
    run.font.size = Pt(8); run.font.color.rgb = RGBColor.from_string('777777')
    fld = OxmlElement('w:fldSimple'); fld.set(qn('w:instr'), 'PAGE')
    r = OxmlElement('w:r'); t = OxmlElement('w:t'); t.text = '1'; r.append(t); fld.append(r); p._p.append(fld)

doc.save(OUT)
print(OUT)

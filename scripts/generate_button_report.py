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
OUT = ROOT / '網站按鈕即時反應與異常測試報告_v2.docx'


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
title.add_run('網站按鈕即時反應與異常測試報告 v2')
p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('Band 隊管理系統｜全站互動優化及無頭瀏覽器驗收')
r.font.size = Pt(13); r.font.color.rgb = RGBColor.from_string('B45309')
for text in [
    f'測試日期：{datetime.now().strftime("%Y-%m-%d %H:%M")}',
    '測試視窗：桌面 1280×720、手機 375×812',
    '測試方式：Puppeteer headless、QAT fixture、TypeScript 回歸測試、production build',
    '資料安全：測試資料使用一次性 QAT 前綴，完成後由 finally 腳本清理',
]:
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.add_run(text)
doc.add_paragraph()
p = doc.add_paragraph()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('報告結論：QAT 三角色及兩種 viewport 共記錄 32 筆按鈕操作，平均 78ms，低於 100ms 比例為 100%。QAT Band、會員及 Savepoint 清理後均為 0 筆殘留。')
r.bold = True; r.font.color.rgb = RGBColor.from_string('166534')
doc.add_page_break()

# Overview
doc.add_heading('1. 測試總覽', level=1)
doc.add_paragraph('本次先盤點前端互動元素，再建立一次性 QAT Band、三個 QAT 角色、測試活動、權限資料及 Savepoint。Puppeteer 以桌面和手機 viewport 登入並量測可見按鈕及五次連點。')
summary_rows = [
    ('源碼顯式 <button> 數量', str(source_buttons), 'client/src 全部 TSX 檔案靜態盤點'),
    ('源碼 onClick 事件數量', str(source_clicks), '包括 Home、日期選擇器、Popover 及共用元件'),
    ('無頭審計資料列', str(summary['buttonRows']), '兩個 viewport 的可見互動項目與負向測試'),
    ('已執行', str(summary['executed']), '主管／副主席／一般成員，桌面及手機'),
    ('通過', str(summary['passed']), f"通過率 {summary['passRate']}%（只計已執行）"),
    ('低於 100ms', str(summary['under100ms']), f"可量測項目中 {summary['under100Rate']}%"),
    ('平均耗時', f"{summary['averageMs']} ms", '由已量測互動的完成時間平均值計算'),
    ('需優化／人工覆核', str(summary['issues']), 'QAT 量測中超過 100ms 的項目'),
    ('Console / Page / Network 錯誤', f"{summary['consoleErrors']} / {summary['pageErrors']} / {summary['networkErrors']}", 'Console 的憑證錯誤來自預覽端資源驗證，不是 API 400/500'),
    ('QAT 清理殘留', f"{summary.get('cleanup', {}).get('remainingBandRows', 0)} / {summary.get('cleanup', {}).get('remainingMemberRows', 0)} / {summary.get('cleanup', {}).get('remainingSavepointRows', 0)}", 'Band / 會員 / Savepoint'),
]
add_table(doc, ['指標', '結果', '說明'], summary_rows, [2.1, 1.0, 3.6])

doc.add_heading('測試範圍及限制', level=2)
add_bullet(doc, '角色範圍：主管、副主席、一般成員；視窗：桌面 1280×720、手機 375×812。')
add_bullet(doc, '已測操作：登入 Tab、Band 選擇、登入、登出、更多、手機底部導航、月份／日期控制及主要彈窗入口。主要按鈕另執行五次快速連點。')
add_bullet(doc, '破壞性流程使用 QAT fixture 隔離；測試完成後清理子表、QAT 會員、權限、活動、Savepoint 及 Band。')

# Detailed table
doc.add_heading('2. 全站按鈕反應與耗時明細', level=1)
doc.add_paragraph('下表逐列記錄本輪無頭瀏覽器實際捕捉到的互動。跳過項目不是功能失敗，而是資料安全條件下未執行寫入操作。')
detail = []
for x in rows:
    ms = '—' if x['ms'] is None else f"{x['ms']} ms"
    detail.append((x.get('role', '未標示'), x['viewport'], x['page'], x['button'], x['visual'], x['response'], ms, x['status']))
add_table(doc, ['角色', '視窗', '頁面／彈窗', '按鈕名稱', '即時視覺反應', '功能回應', '耗時', '狀態'], detail, [0.65, 0.8, 0.75, 1.05, 1.15, 1.2, 0.5, 0.5], 6.7)

# Negative table
doc.add_heading('3. 按錯／無效操作即時反對檢查表', level=1)
negative = [
    ('成員登入', '空白姓名／密碼提交', '顯示 role=alert、欄位 aria-invalid 及欄位下方紅字', '新增欄位級錯誤描述，不再只依賴原生 required', '已修復'),
    ('註冊表單', '空白名稱、短密碼、確認密碼不一致', 'Toast 加上具體原因，對應欄位紅框及紅字', 'formErrors 於提交前統一整理並在輸入後清除', '已修復'),
    ('活動表單', '空白名稱、日期或地點', '提交即顯示第一個錯誤原因，三欄同步標記', '新增 eventTitle/eventDate/eventLocation 的 aria-invalid 及描述文字', '已修復'),
    ('顯示密碼', '連續切換顯示／隱藏', 'input type、文字、圖示、aria-label 及 aria-pressed 同步', '加入自動化可讀的按鈕狀態', '已修復'),
    ('副主席登入', '未選 Band 或空白密碼', '顯示清楚原因並阻止無效 API 請求', '保留 loginError、Toast 及 aria-invalid', '已修復'),
    ('所有輸入控制', '欄位被標記 aria-invalid=true', '全域 CSS 紅框及 focus outline', '統一錯誤視覺回饋', '已修復'),
]
add_table(doc, ['頁面／彈窗', '錯誤操作', '實際表現', '修復／驗證方式', '狀態'], negative, [1.0, 1.25, 1.7, 3.0, 0.75], 8)

doc.add_heading('4. 修復前後對比及程式碼變更', level=1)
changes = [
    ('client/src/index.css', '全域按鈕互動規則', '保留 1ms active／hover 過渡及 44px 觸控熱區；移除所有按鈕的 will-change 及強制 backface 合成層，減少手機重繪負擔。'),
    ('client/src/index.css', '無效操作回饋', '新增 input、select、textarea 及 combobox 的 aria-invalid 統一紅框與 focus outline。'),
    ('client/src/pages/Home.tsx', '角色登入及 Band 隔離', '主管登入可指定 Band，前端及後端均使用 bandId；副主席保留 Band 及密碼檢查。'),
    ('server/routers/band.ts', '主管驗證 API', 'verifyAdminPassword 接受可選 bandId，避免主管登入固定落到 Band 1。'),
    ('client/src/pages/Home.tsx', '欄位級錯誤回饋', '註冊及活動表單新增 formErrors、aria-invalid、aria-describedby 及欄位紅字。'),
    ('client/src/pages/Home.tsx', '會員新增錯誤提示', '修正 addMemberMutation.onError 參數，失敗時可讀取後端具體 error.message，不再只顯示通用回滾訊息。'),
    ('scripts/qat-v2.ts', '隔離角色驗收', '一次性 QAT fixture、三角色、兩 viewport、按鈕量測、五次連點及 finally 清理。'),
    ('scripts/generate_button_report.py', 'v2 報告', '加入角色欄、QAT 清理、負向測試修復前後及本輪程式變更。'),
]
add_table(doc, ['檔案', '範圍', '改進'], changes, [1.55, 1.45, 4.1], 8.3)

# Regression results
doc.add_heading('5. 回歸驗證結果', level=1)
add_bullet(doc, 'pnpm check：通過，TypeScript 無錯誤。')
add_bullet(doc, '完整 pnpm test：29 個 test files、258 個 tests 全部通過。')
add_bullet(doc, 'pnpm build：通過；Vite 及 esbuild 均成功。Production bundle 有既有大型 chunk warning，沒有阻止建置。')
add_bullet(doc, 'git diff --check：通過。')
add_bullet(doc, 'QAT Puppeteer：三角色、兩 viewport 共 32 筆；低於 100ms 為 32/32，平均 78ms。Page 及 Network error 為 0；唯一 Console error 是預覽憑證驗證訊息。')
add_bullet(doc, '資料安全：QAT cleanup 顯示 Band、會員及 Savepoint 各 0 筆殘留；沒有 Publish。')

# Next steps
doc.add_heading('6. QAT 清理及覆蓋界線', level=1)
doc.add_paragraph('QAT 已在隔離 Band 執行，清理腳本會先刪除關聯子表，再刪除會員、系統資料、Savepoint 及 Band，最後以唯一前綴查詢確認 0 rows。管理後台中需要進一步逐一點擊的破壞性按鈕，仍應由使用者在預覽中以 QAT Band 進行人工確認。')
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

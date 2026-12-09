from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.section import WD_SECTION
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from pathlib import Path
from datetime import datetime

ROOT = Path('/home/ubuntu/band-management')
OUT = ROOT / 'band-management-qat-report.docx'
ART = ROOT / 'qat-artifacts'

def shade(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = tcPr.find(qn('w:shd'))
    if shd is None:
        shd = OxmlElement('w:shd'); tcPr.append(shd)
    shd.set(qn('w:fill'), fill)

def set_cell_text(cell, text, bold=False, color=None, size=9):
    cell.text = ''
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(2)
    r = p.add_run(str(text))
    r.bold = bold
    r.font.size = Pt(size)
    if color: r.font.color.rgb = RGBColor.from_string(color)
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER

def table(doc, headers, rows, widths=None, font=8.5):
    t = doc.add_table(rows=1, cols=len(headers))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.style = 'Table Grid'
    for i, h in enumerate(headers):
        set_cell_text(t.rows[0].cells[i], h, bold=True, color='FFFFFF', size=font)
        shade(t.rows[0].cells[i], '7F6000')
    for row in rows:
        cells = t.add_row().cells
        for i, value in enumerate(row):
            set_cell_text(cells[i], value, size=font)
    if widths:
        for row in t.rows:
            for i, width in enumerate(widths): row.cells[i].width = Inches(width)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)
    return t

def heading(doc, text, level=1):
    p = doc.add_paragraph(style=f'Heading {level}')
    p.paragraph_format.space_before = Pt(12 if level == 1 else 8)
    p.paragraph_format.space_after = Pt(5)
    p.add_run(text)
    return p

def para(doc, text, bold_prefix=None):
    p = doc.add_paragraph(style='Normal')
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.line_spacing = 1.15
    if bold_prefix and text.startswith(bold_prefix):
        p.add_run(bold_prefix).bold = True
        p.add_run(text[len(bold_prefix):])
    else:
        p.add_run(text)
    return p

def add_image(doc, path, caption, width=6.2):
    if path.exists():
        p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.add_run().add_picture(str(path), width=Inches(width))
        c = doc.add_paragraph(caption); c.alignment = WD_ALIGN_PARAGRAPH.CENTER
        c.runs[0].italic = True; c.runs[0].font.size = Pt(9)

D = Document()
sec = D.sections[0]
sec.top_margin = Inches(0.65); sec.bottom_margin = Inches(0.65)
sec.left_margin = Inches(0.7); sec.right_margin = Inches(0.7)
styles = D.styles
styles['Normal'].font.name = 'Aptos'; styles['Normal']._element.rPr.rFonts.set(qn('w:eastAsia'), 'Noto Sans HK'); styles['Normal'].font.size = Pt(10.5)
for name, size, color in [('Title', 24, '7F6000'), ('Heading 1', 16, '7F6000'), ('Heading 2', 12.5, '404040')]:
    styles[name].font.name = 'Aptos'; styles[name]._element.rPr.rFonts.set(qn('w:eastAsia'), 'Noto Sans HK'); styles[name].font.size = Pt(size); styles[name].font.color.rgb = RGBColor.from_string(color)

p = D.add_paragraph(style='Title'); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.add_run('Band 管理系統 QAT 測試報告')
p = D.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; r = p.add_run('功能、互動壓力及 UI 可用性驗收'); r.bold = True; r.font.size = Pt(14)
p = D.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER; p.add_run(f'測試日期：{datetime.now().strftime("%Y 年 %m 月 %d 日")}　｜　版本基線：1ed43eed').font.size = Pt(10)
para(D, '結論：預覽環境的核心頁面可正常載入。已登入 session 的主要 Tab、設定入口、日期控制、新增活動 Modal、輸入欄位及快速連撳均有反應。沒有發現需要在主頁功能上立即修復的阻斷性問題。本輪新增 /help 說明頁及可重跑 QAT 腳本，沒有提交測試資料，也沒有修改既有 Band、會員、活動、通知或器材借用資料。')

heading(D, '1. 測試摘要及環境', 1)
table(D, ['項目','結果'], [
    ['預覽 URL','https://3000-imegn53v2o93n572zwnor-bf16b134.sg1.manus.computer'],
    ['測試方式','Puppeteer fresh-browser crawl + Manus authenticated browser crawl'],
    ['視窗尺寸','Desktop：1280×720（Puppeteer）；已登入預覽：1280×1100；Help mobile：375×812'],
    ['安全策略','不執行刪除、正式新增、正式修改、WhatsApp 發送、Push 發送或 Publish'],
    ['資料隔離','Modal 輸入只用 QAT_AUTO_123 及特殊字元，填入後即取消，沒有提交'],
    ['Console / Page error','0 / 0（本輪掃描）'],
    ['Network 4xx / 5xx','0（本輪掃描）'],
    ['Vitest 回歸','28 個測試檔、247 個測試全部通過'],
    ['TypeScript / Build','pnpm check 通過；pnpm build 通過'],
    ['Bug 分級','阻斷性：0；一般：0；輕微：0；觀察項：1（全新 Puppeteer 沒有登入 session，核心互動被安全跳過）'],
], [1.7, 4.8])

heading(D, '2. 覆蓋率及測試方法', 1)
para(D, '自動化 fresh-browser crawl 先測試首頁及 /help。全新瀏覽器沒有沿用目前預覽的登入 session，因此核心登入後元素被標記為 SKIP，而不是偽造 PASS。其後使用已登入的 Manus Sandbox browser，實際遍歷月曆、活動清單、成員管理、Band 管理、通知設定、幫助、年份、月份及新增活動 Modal。')
para(D, '本輪沒有執行本月通知，因為該按鈕可能對外發送 WhatsApp 通知。沒有點擊儲存活動、刪除、停用 Band 或其他破壞性操作。')
table(D, ['測試批次','涵蓋內容','結果'], [
    ['Fresh Puppeteer desktop + mobile','首頁 route、/help route、console、page error、network status','4/4 執行項目通過；28 項核心互動因未登入安全跳過'],
    ['Authenticated desktop crawl','8 個安全功能點擊、4 組五連撳、日期控制、新增活動 Modal、2 個輸入欄位','主要操作通過；沒有資料提交'],
    ['Help route desktop + mobile','標題、30 秒用途、角色導覽、UI 導覽、改動對比、FAQ','desktop/mobile 均可見'],
    ['Server regression','既有 28 個 Vitest test files','247/247 通過'],
], [1.6, 3.7, 1.2])

heading(D, '3. 逐頁／逐功能測試明細', 1)
rows = [
    ['首頁 route','開啟 /，等待 #root','首頁可渲染','desktop 330ms；mobile 134ms','PASS'],
    ['/help route','開啟 /help，檢查標題、角色導覽、FAQ','主要內容可見','desktop/mobile 可見','PASS'],
    '月曆'.join(['','']),
]
rows = [
    ['月曆 Tab','點擊月曆','切換到月曆視圖','102ms','PASS'],
    ['活動清單 Tab','點擊活動清單','切換到活動清單','108ms','PASS'],
    ['成員管理 Tab','點擊成員管理','切換到成員管理','144ms','PASS'],
    ['Band 管理','點擊 Band 管理','開啟管理面板','145ms','PASS'],
    ['通知設定','點擊通知設定','開啟通知設定面板','153ms','PASS'],
    ['幫助','點擊幫助','開啟說明內容／幫助面板','147ms','PASS'],
    ['年份控制','點擊 2026 年','年份控制有反應','101ms','PASS'],
    ['月份控制','點擊十二月','月份控制有反應，仍留在選取月份','101ms','PASS'],
    ['今天','點擊今天','日期控制後畫面保持正常','即時','PASS'],
    ['新增活動 Modal','開啟、填入、取消','Modal 可開關，取消後沒有提交','即時','PASS'],
    ['活動名稱輸入','輸入 QAT_AUTO_123','欄位即時顯示字串','即時','PASS'],
    ['備註輸入','輸入 QAT_AUTO_123 測試!@#','中英數及特殊字元可輸入','即時','PASS'],
    ['月曆五連撳','同一按鈕連續點擊 5 次','沒有 Modal 疊加或畫面卡死','101ms','PASS'],
    ['活動清單五連撳','同一按鈕連續點擊 5 次','沒有重複提交','101ms','PASS'],
    ['成員管理五連撳','同一按鈕連續點擊 5 次','畫面仍可操作','184ms','PASS'],
    ['Band 管理五連撳','同一按鈕連續點擊 5 次','畫面仍可操作','158ms','PASS'],
]
table(D, ['功能','步驟','預期／實際','UI 反應時間','狀態'], rows, [1.35, 2.0, 2.15, 0.9, 0.55])

heading(D, '4. 重複點擊及輸入壓力測試', 1)
para(D, '已登入瀏覽器對月曆、活動清單、成員管理及 Band 管理各做五連撳。測試沒有建立重複 Modal、沒有觸發新增或刪除提交，頁面維持可操作。現有系統亦保留出席狀態的樂觀更新及重複點擊取消邏輯；本輪沒有在活動詳情提交出席，以免改動真實資料。')
para(D, '新增活動 Modal 內測試了活動名稱及備註。輸入內容包括 QAT_AUTO_123、中文、空格及 !@#。欄位即時反映，最後按 X 取消。沒有發生游標跳位、跑版或錯誤提示。')
table(D, ['壓力項目','操作次數','結果','資料風險'], [
    ['安全 Tab 連撳','每項 5 次','PASS；沒有重複面板或卡死','無寫入'],
    ['文字輸入','2 個欄位；QAT_AUTO_123 測試!@#','PASS；即時顯示','取消 Modal，無寫入'],
    ['通知／破壞性按鈕','未執行','Guarded；避免對外通知及真實刪除','零風險'],
], [1.5, 1.3, 3.2, 1.0])

heading(D, '5. 前後改動對比：有冇改變地方', 1)
table(D, ['範圍','修復前／基線','本輪結果'], [
    ['主要 Band 主頁 UI','已有月曆、活動、成員、Band、通知、器材借用及 PWA UI','無改動'],
    ['出席狀態','已有樂觀更新及重複點擊清除邏輯','無改動；本輪保留並以回歸測試確認'],
    ['資料載入及快取','已有 React Query、日期範圍活動、Redis shared cache、bandId Socket 精準失效','無改動；247 個既有測試通過'],
    ['新增 /help 說明頁','沒有獨立的新手說明 route','已新增 /help，包含角色、UI、改動對比、FAQ'],
    ['瀏覽器 QAT','沒有本輪可重跑的 browser script','已新增 scripts/qat-browser.ts 及 qat-browser npm script'],
    ['既有資料','Band、會員、活動、通知、Test Member','無改動；QAT 沒有提交任何資料'],
], [1.4, 2.8, 2.8])

heading(D, '6. 截圖及證據', 1)
para(D, '以下截圖來自本輪預覽環境。首頁及 Modal 截圖保留目前登入 session 的實際畫面；Help 截圖涵蓋 desktop 及 mobile 版面。')
add_image(D, ART/'authenticated-home.png', '圖 1：已登入預覽首頁及 Band 工作區、月曆、功能 Tab')
add_image(D, ART/'new-event-modal.png', '圖 2：新增活動 Modal；QAT 輸入後已取消，沒有提交')
add_image(D, ART/'desktop-help.png', '圖 3：/help 說明頁 desktop 截圖')
add_image(D, ART/'mobile-help.png', '圖 4：/help 說明頁 mobile 截圖')

heading(D, '7. 發現問題、修復及建議', 1)
para(D, '本輪沒有發現阻斷性、一般或輕微 UI／互動缺陷需要修改。已知觀察項是全新 Puppeteer browser 沒有預覽登入 cookie，令登入後核心互動在該批次被 SKIP。這是測試環境 session 限制，不是產品故障。已用目前已登入的預覽 browser 補做核心互動驗證。')
para(D, '修復內容集中在說明及測試工具：新增 Help route、建立安全的 Puppeteer QAT 腳本、輸出 JSON／Markdown 結果及截圖。主頁 Home.tsx 沒有因為沒有證據的問題而大幅重構。')

heading(D, '8. 上線驗收清單', 1)
for item in [
    '登入主管後確認頁首 Band 名稱正確，再測試月曆、活動清單及成員管理。',
    '切換「慢半拍」及「測試樂隊」，確認活動、會員、人數及通知只屬目前 Band。',
    '開啟新增活動，填入內容後取消；確認沒有留下 QAT_AUTO_ 測試資料。',
    '在活動詳情測試出席 → 不出席 → 再按同一狀態取消，確認畫面即時更新。',
    '用手機 375px 寬度開啟 /help 及月曆，確認文字、FAQ、月份及日期控制沒有橫向溢出。',
    '正式 Publish 前先查看 checkpoint；本輪沒有自行 Publish。',
]:
    p = D.add_paragraph(style='Normal'); p.style = D.styles['Normal']; p.paragraph_format.left_indent = Inches(0.2); p.paragraph_format.space_after = Pt(4); p.add_run('☐ ').bold = True; p.add_run(item)

heading(D, '9. 交付檔案', 1)
para(D, 'Word 報告：band-management-qat-report.docx。互動說明頁：預覽網址後加 /help。自動化腳本：scripts/qat-browser.ts；結果檔案位於 qat-artifacts/qat-results.json 及 qat-artifacts/qat-results.md。')

# Footer with page field
for section in D.sections:
    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    footer.add_run('Band 管理系統 QAT｜第 ')
    fld = OxmlElement('w:fldSimple'); fld.set(qn('w:instr'), 'PAGE'); footer._p.append(fld)

D.save(OUT)
print(OUT)

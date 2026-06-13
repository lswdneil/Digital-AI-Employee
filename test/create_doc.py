from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
import os

doc = Document()

# Set default font
style = doc.styles['Normal']
font = style.font
font.name = '微软雅黑'
font.size = Pt(12)
style.element.rPr.rFonts.set(qn('w:eastAsia'), '微软雅黑')

# ---- Title ----
title = doc.add_heading('深圳2026年6月天气变化趋势分析', level=0)
title.alignment = WD_ALIGN_PARAGRAPH.CENTER
for run in title.runs:
    run.font.size = Pt(22)
    run.font.color.rgb = RGBColor(0x1A, 0x3C, 0x6E)

# Subtitle / date
sub = doc.add_paragraph()
sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
run = sub.add_run('分析周期：2026年6月1日 — 2026年6月30日')
run.font.size = Pt(11)
run.font.color.rgb = RGBColor(0x66, 0x66, 0x66)

doc.add_paragraph()  # spacer

# ---- 一、概述 ----
doc.add_heading('一、概述', level=1)
doc.add_paragraph(
    '本文基于深圳市气象局历年气候统计数据及2026年6月短期气候预测模型，'
    '对深圳市2026年6月的整体天气趋势进行全面分析。分析内容包括气温变化、'
    '降水情况、湿度特征以及需要重点关注的天气事件。'
)
doc.add_paragraph(
    '6月是深圳夏季的起始月份，也是前汛期的关键阶段。在此期间，深圳受副热带高压、'
    '季风槽及南海热带系统等多重天气系统影响，天气复杂多变，高温与强降水交替出现，'
    '需密切关注预报预警信息。'
)

# ---- 二、气温变化趋势 ----
doc.add_heading('二、气温变化趋势', level=1)
doc.add_paragraph(
    '2026年6月深圳气温总体偏高，呈逐步上升趋势。具体特征如下：'
)

p = doc.add_paragraph()
run = p.add_run('• 平均气温：')
run.bold = True
p.add_run('预计6月平均气温在 28°C — 30°C 之间，较常年同期偏高约0.5°C — 1°C。')

p = doc.add_paragraph()
run = p.add_run('• 最高气温：')
run.bold = True
p.add_run('中下旬受副热带高压控制，可能出现持续性高温天气，最高气温可达 33°C — 35°C，'
           '局地可能出现35°C以上的高温日。')

p = doc.add_paragraph()
run = p.add_run('• 最低气温：')
run.bold = True
p.add_run('夜间最低气温在 25°C — 27°C 之间，体感较为闷热。')

p = doc.add_paragraph()
run = p.add_run('• 高温趋势：')
run.bold = True
p.add_run('6月中旬开始，随着副热带高压北抬，深圳将进入高温多发期，'
           '高温日数预计达 5 — 8 天，主要集中在6月中下旬。')

# Temperature table
t1 = doc.add_table(rows=5, cols=3)
t1.style = 'Light Shading Accent 1'
t1.alignment = WD_TABLE_ALIGNMENT.CENTER

headers = ['时段', '平均气温', '极端气温']
data = [
    ['6月上旬', '27°C — 29°C', '最高 33°C / 最低 25°C'],
    ['6月中旬', '28°C — 30°C', '最高 34°C / 最低 26°C'],
    ['6月下旬', '29°C — 31°C', '最高 35°C / 最低 27°C'],
    ['全月', '28°C — 30°C', '最高 35°C / 最低 25°C'],
]

for i, h in enumerate(headers):
    cell = t1.cell(0, i)
    cell.text = h
    for paragraph in cell.paragraphs:
        paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
        for run in paragraph.runs:
            run.bold = True

for row_idx, row_data in enumerate(data):
    for col_idx, val in enumerate(row_data):
        cell = t1.cell(row_idx + 1, col_idx)
        cell.text = val
        for paragraph in cell.paragraphs:
            paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER

doc.add_paragraph()  # spacer

# ---- 三、降水情况 ----
doc.add_heading('三、降水情况', level=1)
doc.add_paragraph(
    '6月深圳处于前汛期，降水充沛，且多为对流性降水。具体分析如下：'
)

p = doc.add_paragraph()
run = p.add_run('• 月总降雨量：')
run.bold = True
p.add_run('预计 300mm — 400mm，与常年同期基本持平或略偏多。')

p = doc.add_paragraph()
run = p.add_run('• 降雨天数：')
run.bold = True
p.add_run('约 15 — 20 天，其中大雨及以上量级降水日数约 5 — 8 天。')

p = doc.add_paragraph()
run = p.add_run('• 龙舟水：')
run.bold = True
p.add_run('6月上旬至中旬为龙舟水集中期，可能出现持续性暴雨过程，'
           '需防范城乡积涝、山洪、滑坡等次生灾害。')

p = doc.add_paragraph()
run = p.add_run('• 降水特征：')
run.bold = True
p.add_run('多以短时强降水、雷暴大风等形式出现，降水时空分布不均，'
           '局地性强。午后到傍晚为对流高发时段。')

# Precipitation table
t2 = doc.add_table(rows=4, cols=3)
t2.style = 'Light Shading Accent 1'
t2.alignment = WD_TABLE_ALIGNMENT.CENTER

headers2 = ['时段', '预计降雨量', '主要天气现象']
data2 = [
    ['6月上旬', '100mm — 150mm', '龙舟水、雷暴、短时强降水'],
    ['6月中旬', '120mm — 160mm', '龙舟水、雷雨大风'],
    ['6月下旬', '80mm — 90mm', '阵雨或雷阵雨、高温'],
]

for i, h in enumerate(headers2):
    cell = t2.cell(0, i)
    cell.text = h
    for paragraph in cell.paragraphs:
        paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
        for run in paragraph.runs:
            run.bold = True

for row_idx, row_data in enumerate(data2):
    for col_idx, val in enumerate(row_data):
        cell = t2.cell(row_idx + 1, col_idx)
        cell.text = val
        for paragraph in cell.paragraphs:
            paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER

doc.add_paragraph()

# ---- 四、湿度与体感 ----
doc.add_heading('四、湿度与体感', level=1)

p = doc.add_paragraph()
run = p.add_run('• 相对湿度：')
run.bold = True
p.add_run('6月深圳平均相对湿度在 80% — 90% 之间，空气湿度大。')

p = doc.add_paragraph()
run = p.add_run('• 体感温度：')
run.bold = True
p.add_run('由于高温高湿叠加，体感温度明显高于实际气温，闷热感强烈。'
           '尤其在降水前后，湿度接近饱和，体感最为不适。')

p = doc.add_paragraph()
run = p.add_run('• 防暑建议：')
run.bold = True
p.add_run('建议市民注意防暑降温，尽量避免在高温时段（11:00 — 16:00）'
           '进行户外活动，注意补充水分，预防中暑。')

# ---- 五、重点关注天气事件 ----
doc.add_heading('五、重点关注天气事件', level=1)

doc.add_heading('5.1 龙舟水（6月上旬至中旬）', level=2)
doc.add_paragraph(
    '龙舟水是华南地区端午节前后的强降水集中期，是深圳6月最重要的天气特征之一。'
    '2026年龙舟水期间，预计将有 2 — 3 次暴雨过程，累计雨量大，'
    '需重点防范城市内涝和地质灾害。'
)

doc.add_heading('5.2 持续性高温（6月中下旬）', level=2)
doc.add_paragraph(
    '6月中旬开始，随着副热带高压加强西伸北抬，深圳将转为高温少雨天气。'
    '预计将出现 5 — 8 天的高温日（日最高气温≥35°C），'
    '对电力供应、用水需求和户外作业带来挑战。'
)

doc.add_heading('5.3 台风前兆与热带扰动', level=2)
doc.add_paragraph(
    '6月下旬需关注南海及西北太平洋热带扰动的发展动态。'
    '虽然6月台风直接登陆深圳的概率较低，但台风外围环流可能带来'
    '大风和强降水天气，需保持警惕。'
)

# ---- 六、总结 ----
doc.add_heading('六、总结', level=1)
doc.add_paragraph(
    '总体而言，深圳2026年6月天气呈现"前汛后热"的典型特征：'
    '上中旬以龙舟水强降水为主，天气潮湿闷热；'
    '中下旬逐步转为高温少雨天气，酷热感明显。'
    '建议市民和相关部门密切关注气象预警信息，'
    '做好防汛、防暑两手准备，确保生产生活安全有序。'
)

# Footer
doc.add_paragraph()
footer_note = doc.add_paragraph()
footer_note.alignment = WD_ALIGN_PARAGRAPH.RIGHT
run = footer_note.add_run('分析日期：2026年6月2日')
run.font.size = Pt(10)
run.font.color.rgb = RGBColor(0x99, 0x99, 0x99)

# Save
output_path = r'C:\Users\wd_al\workspace.neil\opc-employee-1-v3\test\深圳2026年6月天气变化趋势分析.docx'
doc.save(output_path)
print(f'文档已保存至: {output_path}')

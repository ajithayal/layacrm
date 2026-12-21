"""Workbook formatting and selection for reports built from permitted workspace records."""
from collections import Counter
from datetime import datetime, timezone

from .assets import check, export_rows

VIEWS = {
    "report": ("Asset inventory", "Category"),
    "employees": ("Employee assignments", "Custodian"),
    "stock": ("Stock on hand", "Category"),
    "networkReport": ("Network monitoring", "Site"),
    "softwareReport": ("Software licenses", "Product"),
}


def report_rows(records, view):
    """Keep the export separate from privileged account, network and free-text fields."""
    cols, raw, _ = export_rows(records)
    heading = VIEWS[view][1]
    detail = ["Asset ID", "Name", "Type", "Asset Serial No.", "Status", "Group", "User Name",
              "Work Location", "Floor", "Department", "Make", "Model", "Ownership", "Legacy ID",
              "Total", "Live", "Stock", "Stock fault"]
    if view == "networkReport":
        detail += ["Monitoring"]
    totals, rows = {}, []
    for item, values in zip(records, raw):
        r = dict(zip(cols, values))
        software = r["Entry type"] == "License"
        check(software == (view == "softwareReport"), "Report changed. Refresh the page.", 409)
        key = r["Type"]
        if view == "employees":
            check(item["stage"] == "Assigned", "Assignment changed. Refresh the page.", 409)
            key = r["User Name"]
        elif view == "networkReport":
            monitor = next((w for w in item.get("work", []) if w["kind"] == "monitoring"), None)
            check(monitor, "Monitoring data changed.", 409)
            r["Monitoring"] = monitor["state"]
            key = r["Work Location"] or ("" if item.get("sheet") else item["branch"])
        elif view == "stock":
            check(r["Stock"] > 0, "Stock changed. Refresh the page.", 409)
            r.update(Total=r["Stock"], Live=0)
        if r["Source status"] in ("SOLD", "SCRAP") and item["stage"] == "Retired":
            r["Status"] = r["Source status"]
        rows.append([r[k] for k in detail])
        totals.setdefault(key or "Unspecified", Counter()).update(
            total=r["Total"], live=r["Live"], stock=r["Stock"], faulty=r["Stock fault"],
            repair=r["Total"] if item["stage"] == "Under repair" else 0,
            retired=r["Total"] if item["stage"] == "Retired" else 0,
        )
    summary = [heading, "Total", "Live", "Stock", "Faults in stock", "Under repair", "Retired"]
    return detail, rows, (summary, [
        [k, *(c[n] for n in ("total", "live", "stock", "faulty", "repair", "retired"))]
        for k, c in sorted(totals.items(), key=lambda x: (-x[1]["total"], x[0]))
    ])


def format_book(book, company, view=None):
    from openpyxl.chart import BarChart, DoughnutChart, Reference
    from openpyxl.chart.series import DataPoint
    from openpyxl.formatting.rule import DataBarRule
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter as letter
    from openpyxl.worksheet.table import Table, TableStyleInfo

    register, summary = book.worksheets
    navy, teal, red, blue, gold = "152C50", "087E79", "D53A35", "285FCA", "CB780E"
    def fill(color):
        return PatternFill("solid", fgColor=color)

    for ws, name in ((register, "EquipmentRows"), (summary, "AssetSummary")):
        ws.sheet_view.showGridLines = False
        ws.sheet_properties.pageSetUpPr.fitToPage = True
        ws.page_setup.orientation = "landscape"
        ws.page_setup.fitToWidth = 1
        ws.page_setup.fitToHeight = 0
        ws.print_title_rows = "1:1"
        ws.sheet_properties.tabColor = teal if ws == summary else blue
        ws.freeze_panes = "B2" if ws == summary else "C2"
        ws.row_dimensions[1].height = 30
        for column in ws.columns:
            header = column[0]
            header.alignment = Alignment(vertical="center")
            width = max(len(str(c.value or "")) for c in column)
            ws.column_dimensions[header.column_letter].width = max(len(header.value)+6, min(42, max(14, width+3)))
        if ws.max_row > 1:
            ws.auto_filter.ref = None
            table = Table(displayName=name, ref=ws.dimensions)
            table.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2", showRowStripes=True)
            ws.add_table(table)
            if ws == summary:
                n = "B" if view else "D"
                ws.conditional_formatting.add(f"{n}2:{n}{ws.max_row}",
                    DataBarRule(start_type="num", start_value=0, end_type="max", color="81C8CF"))

    dash = book.create_sheet("Dashboard", 0)
    # Keep the original inventory export's active register for existing importers.
    book.active = dash if view else register
    dash.sheet_view.showGridLines = False
    dash.sheet_view.zoomScale = 85
    dash.sheet_properties.tabColor = navy
    dash.sheet_properties.pageSetUpPr.fitToPage = True
    dash.page_setup.orientation = "landscape"
    dash.page_setup.fitToWidth = dash.page_setup.fitToHeight = 1
    dash.print_area = "A1:P32"
    for n in range(1, 17):
        dash.column_dimensions[letter(n)].width = 9.8
    def block(start, end, row, value, background, ink="FFFFFF", size=11):
        if start != end:
            dash.merge_cells(start_row=row, start_column=start, end_row=row, end_column=end)
        c = dash.cell(row, start, value)
        if isinstance(value, str):
            c.data_type = "s"
        c.fill = fill(background)
        c.alignment = Alignment(vertical="center", indent=1)
        c.font = Font(name="Calibri", bold=True, color=ink, size=size)
        dash.row_dimensions[row].height = 34 if size > 14 else 23
    title, label = VIEWS.get(view, ("Inventory overview", "Equipment type"))
    block(1, 16, 1, company + "    /    " + title, navy, size=19)
    block(1, 16, 2, f"{register.max_row-1:,} records    •    {datetime.now(timezone.utc):%d %b %Y, %H:%M UTC}    •    Open Summary or the register for filterable tables", "E5EDF8", navy)
    grouped, totals, seats = Counter(), Counter(), 0
    for row in list(summary.values)[1:]:
        if not view and row[0] == "Software":
            seats += row[3]
            continue
        total, live, stock, faulty, repair, retired = row[-6:]
        grouped[row[0] if view else row[2]] += total
        totals.update(total=total, live=live, stock=stock, faulty=faulty, repair=repair, retired=retired)
    metrics = [
        ("LICENSE SEATS" if view=="softwareReport" else "TOTAL UNITS", totals["total"], navy),
        ("IN USE", totals["live"], teal), ("AVAILABLE", totals["stock"]-totals["faulty"], blue),
        ("FAULTY STOCK", totals["faulty"], red),
    ]
    for i,(name,value,color) in enumerate(metrics):
        block(1+4*i,4+4*i,4,name,color)
        block(1+4*i,4+4*i,5,value,"F0F5FA",color,20)
    note = "Stock includes faulty units. Available excludes them."
    if not view:
        note += f"   Equipment totals exclude {seats:,} software seats."
    block(1,16,6,note,"FFFFFF",navy)
    series = [("In use",totals["live"]), ("Available",totals["stock"]-totals["faulty"]),
              ("Faulty",totals["faulty"]),("In repair",totals["repair"]),("Retired",totals["retired"])]
    for col, header, entries in [(1,"Status",series),(9,label,grouped.most_common(8))]:
        block(col,col+4,24,header,navy)
        block(col+5,col+6,24,"Units",navy)
        for ix,(name,value) in enumerate(entries,25):
            bg="EEF4FA" if ix%2 else "FAFBFE"
            block(col,col+4,ix,str(name),bg,navy)
            block(col+5,col+6,ix,value,bg,teal)
        if not entries or not any(v for _,v in entries):
            continue
        chart = DoughnutChart() if col == 1 else BarChart()
        chart.title = "Unit status" if col == 1 else "Top 8 by " + label.lower()
        chart.height,chart.width = 8.2,14.7
        chart.add_data(Reference(dash,min_col=col+5,min_row=24,max_row=24+len(entries)),titles_from_data=True)
        chart.set_categories(Reference(dash,min_col=col,min_row=25,max_row=24+len(entries)))
        if col == 1:
            chart.holeSize = 65
            for i,color in enumerate([teal,blue,red,gold,"7C8AA3"]):
                point = DataPoint(idx=i)
                point.graphicalProperties.solidFill = color
                chart.series[0].data_points.append(point)
        else:
            chart.type = "bar"
            chart.legend = None
            chart.series[0].graphicalProperties.solidFill = blue
            chart.y_axis.scaling.min = 0
        dash.add_chart(chart, "A7" if col == 1 else "I7")

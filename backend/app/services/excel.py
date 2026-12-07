"""Excel (.xlsx) files for every download, and reading uploaded Excel (or older CSV) files back."""
import csv
import io

from fastapi import HTTPException
from fastapi.responses import Response
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from app.services.http import content_disposition

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
HEADER_FILL = PatternFill("solid", fgColor="DCE6F0")


def workbook_bytes(wb: Workbook) -> bytes:
    out = io.BytesIO(); wb.save(out)
    return out.getvalue()


def xlsx_response(data: bytes, name: str) -> Response:
    return Response(data, media_type=XLSX, headers={"Content-Disposition": content_disposition(name.replace(" ", "-"), "attachment")})


def fit_columns(ws, min_width: int = 6, max_width: int = 45) -> None:
    widths = {}
    for row in ws.iter_rows():
        for c in row:
            if c.value is not None:
                widths[c.column] = max(widths.get(c.column, 0), len(str(c.value)))
    for col, w in widths.items():
        ws.column_dimensions[get_column_letter(col)].width = max(min_width, min(max_width, w + 2))


def style_header(ws, row: int) -> None:
    for c in ws[row]:
        if c.value is not None:
            c.font = Font(bold=True); c.fill = HEADER_FILL; c.alignment = Alignment(vertical="center", wrap_text=True)


def table_xlsx(name: str, header: list, rows: list[list], sheet: str = "Sheet1") -> Response:
    """A plain table: bold header row, frozen, columns sized to fit."""
    wb = Workbook(); ws = wb.active; ws.title = sheet[:31]
    ws.append(header)
    for r in rows:
        ws.append(["" if v is None else v for v in r])
    style_header(ws, 1); ws.freeze_panes = "A2"; fit_columns(ws)
    return xlsx_response(workbook_bytes(wb), name)


def cell_text(v) -> str:
    """An uploaded cell as text: 70.0 → "70", empty → ""."""
    if v is None: return ""
    if isinstance(v, float) and v.is_integer(): return str(int(v))
    return str(v).strip()


def read_rows(raw: bytes) -> list[list[str]]:
    """Rows of the first sheet of an uploaded .xlsx (or a .csv downloaded before the switch to Excel), as text."""
    if raw[:2] == b"PK":  # .xlsx is a zip
        try:
            wb = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
        except Exception as exc:
            raise HTTPException(422, "This Excel file could not be read. Save it again as .xlsx and retry.") from exc
        ws = wb.worksheets[0]
        return [[cell_text(v) for v in row] for row in ws.iter_rows(values_only=True)]
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(422, "Upload the Excel (.xlsx) file") from exc
    return [[c.strip() for c in r] for r in csv.reader(io.StringIO(text))]

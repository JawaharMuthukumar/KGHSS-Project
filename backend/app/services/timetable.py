"""Combined classes: one teacher taking two or more sections together (e.g. 12A + 12B English) in the same period.

They are stored as ordinary timetable entries — the same teacher, weekday and period in each class — so every class
keeps its own timetable. A teacher's week shows them as one period: "12A + 12B".
"""
from collections import OrderedDict


def merge_combined(entries: list[dict]) -> list[dict]:
    """A teacher's entries ({weekday, period, class_code, subject, …}) with a combined period turned into one entry:
    class_code "12A + 12B", class_codes [...], combined True. Order is kept."""
    slots: "OrderedDict[tuple, dict]" = OrderedDict()
    for e in entries:
        key = (e["weekday"], e["period"])
        if key not in slots:
            slots[key] = {**e, "class_codes": [e["class_code"]], "combined": False}
            continue
        slot = slots[key]
        if e["class_code"] not in slot["class_codes"]:
            slot["class_codes"].append(e["class_code"])
            slot["class_code"] = " + ".join(slot["class_codes"])
            slot["combined"] = True
    return list(slots.values())

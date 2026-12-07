"""HTTP helpers."""
from urllib.parse import quote


def content_disposition(filename: str, kind: str = "inline") -> str:
    """A Content-Disposition value that works for any file name. HTTP headers must be Latin-1, so a Tamil name
    (e.g. "அன்றாட வாழ்வில் வேதியியல்.pdf") would crash the response; send an ASCII copy in `filename` plus the
    real name UTF-8 encoded in `filename*`, which browsers prefer."""
    name = (filename or "file").replace("\r", " ").replace("\n", " ")
    ascii_name = "".join(c if c.isascii() and (c.isalnum() or c in "-_. ()") else "_" for c in name).strip() or "file"
    return f"{kind}; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(name, safe='')}"

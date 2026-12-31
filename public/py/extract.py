"""Reads words and tables out of a PDF with pdfplumber. Runs in the browser under Pyodide."""
import io, json, sys, types, logging

class _Anything(types.ModuleType):
    """Stands in for libraries pdfplumber imports only for drawing and for encrypted files."""
    __path__ = []
    def __getattr__(self, name):
        if name.startswith("__"): raise AttributeError(name)
        return type(name, (), {})

for name in ["PIL", "PIL.Image", "PIL.ImageDraw", "pypdfium2", "pypdfium2.raw", "cryptography", "cryptography.hazmat",
             "cryptography.hazmat.backends", "cryptography.hazmat.primitives", "cryptography.hazmat.primitives.ciphers",
             "cryptography.hazmat.primitives.ciphers.algorithms", "cryptography.hazmat.primitives.ciphers.modes", "cryptography.hazmat.decrepit", 
             "cryptography.hazmat.decrepit.ciphers", "cryptography.hazmat.decrepit.ciphers.algorithms", "cryptography.hazmat.primitives.ciphers.base"]:
    if name not in sys.modules: sys.modules[name] = _Anything(name)
logging.disable(logging.WARNING)
import pdfplumber

def straight(o):
    m = o.get("matrix")
    return o["object_type"] != "char" or m is None or (abs(m[1]) < 0.01 and abs(m[2]) < 0.01)

def lines_of(words, ids):
    out = []
    for i in sorted(ids, key=lambda i: (round(words[i]["top"]), words[i]["x0"])):
        w = words[i]
        if out and abs(words[out[-1][-1]]["top"] - w["top"]) < max(2, (w["bottom"] - w["top"]) * 0.5): out[-1].append(i)
        else: out.append([i])
    return [sorted(l, key=lambda i: words[i]["x0"]) for l in out]

def cells_to_lines(words, table):
    rows = []
    for row in table.rows:
        cells = []
        for c in row.cells:
            if c is None: cells.append(None); continue
            x0, t, x1, b = c
            cells.append(lines_of(words, [i for i, w in enumerate(words) if x0 <= (w["x0"] + w["x1"]) / 2 <= x1 and t <= (w["top"] + w["bottom"]) / 2 <= b]))
        rows.append(cells)
    return rows

def good(rows):
    if len(rows) < 3 or max(len(r) for r in rows) < 3: return False
    cells = [c for r in rows for c in r]
    return sum(1 for c in cells if c) >= 0.7 * len(cells)

def extract(data):
    pages = []
    with pdfplumber.open(io.BytesIO(bytes(data))) as pdf:
        for p in pdf.pages:
            q = p.filter(straight)
            words = q.extract_words(x_tolerance_ratio=0.16, use_text_flow=False, keep_blank_chars=False)
            tables = [cells_to_lines(words, t) for t in q.find_tables()]
            if not tables and words:
                guess = [cells_to_lines(words, t) for t in q.find_tables({"vertical_strategy": "text", "horizontal_strategy": "text"})]
                tables = [t for t in guess if good(t)]
            pages.append({"w": float(p.width), "h": float(p.height), "tables": tables,
                          "words": [{"x": round(w["x0"], 1), "y": round(w["top"], 1), "w": round(w["x1"] - w["x0"], 1), "h": round(w["bottom"] - w["top"], 1), "t": w["text"]} for w in words]})
            p.close()
    return json.dumps(pages)

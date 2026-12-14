"""Puts everything in src/ and lib/ into one file: index.html.

python build.py          the version to share
python build.py --test   test.html, which may load test photos from its own server
"""
import base64
import hashlib
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
read = lambda p: (HERE / p).read_text("utf-8")
test = "--test" in sys.argv

code = read("src/layout.js") + read("src/engine.js") + read("src/pdf.js")
licences = (
    "This page includes:\n\n"
    "libheif 1.23 with libde265, compiled for JavaScript as libheif-js 1.23.7 (unchanged), GNU Lesser General Public License 3.\n"
    "Source: https://github.com/catdad-experiments/libheif-js, https://github.com/strukturag/libheif, https://github.com/strukturag/libde265\n"
    "You may replace it: it is the text of the element with the id \"libheif\" in this file.\n\n"
    "Roboto Light and Bold, Copyright Google, Apache License 2.0. Source: https://github.com/googlefonts/roboto\n\n"
    + read("lib/libheif-LICENSE.txt") + "\n\n" + read("lib/Roboto-LICENSE.txt"))
pack = lambda p: base64.b64encode((HERE / p).read_bytes()).decode()
fill = {"FONT": pack("lib/Roboto-Light.ttf"), "FONTBOLD": pack("lib/Roboto-Bold.ttf"), "ICONPNG": pack("src/icon-48.png"), "ICONSVG": pack("src/icon.svg"), "ICONHOME": pack("src/icon-180.png"),
        "LIBHEIF": read("lib/libheif-bundle.js"), "LICENCES": licences, "WORKER": read("src/worker.js")}
for name, text in fill.items():
    if re.search(r"</script|<!--", text, re.I):
        raise SystemExit(f"{name} cannot be embedded as it is")

page = read("src/page.html").replace("/*CODE*/\n", code)
main = page[page.rindex("<script>") + 8:page.rindex("</script>")]
digest = base64.b64encode(hashlib.sha256(main.encode()).digest()).decode()
# connect-src 'none': the browser itself refuses to send or load anything
policy = (f"default-src 'none'; script-src 'sha256-{digest}' blob: 'wasm-unsafe-eval'; worker-src blob:; style-src 'unsafe-inline'; "
          f"img-src blob: data:; connect-src {chr(39)+'self'+chr(39) if test else chr(39)+'none'+chr(39)}; form-action 'none'; base-uri 'none'")
page = page.replace("<!--POLICY-->", f'<meta http-equiv="Content-Security-Policy" content="{policy}">\n<meta name="referrer" content="no-referrer">')
for name, text in fill.items():
    page = page.replace(f"<!--{name}-->", text)
out = HERE / ("test.html" if test else "index.html")
out.write_text(page, "utf-8", newline="\n")
print(out.name, f"{out.stat().st_size / 1e6:.1f} MB")

"""Build the in-page formula chapter with Python 3 and Pandoc 3.
Run from the repo root: python3 formula-source/build.py formula-source/foy-01.txt index.html
Reuse the same section slots and style/script for future worksheets.
"""
import re
import subprocess
import sys
from pathlib import Path
from html import escape as esc

source, dest = map(Path, sys.argv[1:])
notes, inline = source.read_text(encoding="utf-8").split("% Gövde\n")
page = dest.read_text(encoding="utf-8")
groups, cards, equations, links = {}, {}, [], {}
lines = iter(notes.splitlines())
for line in lines:
    if line.startswith("# "):
        group = line[2:]
        groups[group] = []
    elif line.startswith("@"):
        key, title, target, ref = line[1:].split("|")
        assert key not in cards and re.fullmatch(r"[a-z0-9-]+", key)
        assert f'id="{target}"' in page
        groups[group].append(key)
        result = next(lines)
        equations.append(result)
        steps = []
        cards[key] = title, target, ref, result, steps
    elif line.startswith("="):
        equations.append(line[1:])
        steps[-1].append(line[1:])
    elif line:
        assert "\\" not in line, line
        steps.append([line])
for item in inline.splitlines():
    num, key, tex = item.split("|", 2)
    assert key in cards
    pieces = re.split(r",?\\qquad\s*", tex)
    if num == "15":
        pieces = re.split(r",\\quad\s*", tex)
    equations.extend(pieces)
    links[num] = key, pieces

# Inline LaTeX in article paragraphs. Existing MathML is kept on rebuild.
inline_pattern = re.compile(r'\\\((.+?)\\\)')
paragraph = re.compile(r'<p id="not-\d+".*?</p>')
for para in paragraph.findall(page):
    equations.extend(inline_pattern.findall(para))

unique = list(dict.fromkeys(equations))
proc = subprocess.run(["pandoc","-f","markdown","-t","html","--mathml","--wrap=none"],
    input="\n\n".join("$$"+e+"$$" for e in unique),text=True,capture_output=True,check=True)
if proc.stderr:
    raise ValueError(proc.stderr)
rendered = proc.stdout.splitlines()
assert len(unique) == len(rendered)
cache = {}
for expr, html in zip(unique, rendered):
    assert html.startswith("<p><math ") and html.endswith("</math></p>"), expr
    cache[expr] = '<span class="fxeq">'+html[3:-4]+'</span>'

def eq(expr):
    return cache[expr]

def render_paragraph(match):
    def replace_one(m):
        return eq(m[1]).split('>',1)[1][:-7].replace('display="block"','display="inline"')
    return inline_pattern.sub(replace_one, match[0])
page = paragraph.sub(render_paragraph, page)

def replace_body(match):
    num = match[1]
    key, pieces = links[num]
    return (f'<div class="formula" id="not-{num}">'+''.join(map(eq,pieces))
            +f'<a href="#f-{key}">Adımları gör →</a></div>')

assert set(re.findall(r'<div class="formula" id="not-(\d+)">', page)) == set(links)
page = re.sub(r'<div class="formula" id="not-(\d+)">.*?</div>', replace_body, page, flags=re.S)
markup = ['''<section id="formuller"><span class="cap">FÖY 01 &nbsp; / &nbsp; BÖLÜM 09</span>
<h2 id="fx-title">Formüller ve türetimler</h2>
<p>Önce sonucu incele. Kartı açınca başlangıç varsayımlarını, ara işlemleri ve sayısal örnekleri görebilirsin. Temel yasalar ve postulatlarda hangi adımın kabul edildiği ayrıca belirtiliyor.</p>
<div class="fxbar"><label>Formül ara<input id="fxfind" type="search" placeholder="Örn. A3b, varyans, eşik, λ"></label>
<label>Konu<select id="fxgroup"><option value="">Tüm konular</option>''']
for i, group in enumerate(groups):
    markup.append(f'<option value="{i}">{esc(group)}</option>')
markup.append('''</select></label></div>
<div class="fxrow"><span id="fxcount" class="tiny" role="status"></span><button id="fxreset" hidden>Temizle</button><button id="fxall">Tüm adımları aç</button></div>''')
n = 0
for i, (group, members) in enumerate(groups.items()):
    markup.append(f'<div class="fxgroup" data-group="{i}"><h3>{esc(group)}</h3>')
    for key in members:
        title, target, ref, result, steps = cards[key]
        n += 1
        markup.append(f'''<details class="fx" id="f-{key}" data-label="{esc(ref+' · '+title)}">
<summary><span class="fxhead"><span class="fxref">{n:02d} / {esc(ref)}</span><strong>{esc(title)}</strong></span>
{eq(result)}<span class="fxexpand">{len(steps)} adım</span></summary><ol>''')
        code = [result]
        for desc,*math in steps:
            code.extend(math)
            markup.append('<li>'+esc(desc)+''.join(map(eq,math))+'</li>')
        tex = "\n\n".join(r"\["+e+r"\]" for e in dict.fromkeys(code))
        back = next(('not-'+k for k,v in links.items() if v[0]==key),target)
        markup.append(f'''</ol><details class="tex"><summary>LaTeX kodunu göster</summary><pre>{esc(tex)}</pre></details>
<div class="fxlinks"><a href="#{back}">← Derse dön</a><a href="#formuller">Formül dizini ↑</a></div></details>''')
    markup.append('</div>')
markup.append('''<div class="end"><button data-done="9"></button><a href="#basla">Başa dön →</a></div></section>''')
start, end = '<!-- Formüller -->', '<!-- /Formüller -->'
assert page.count(start) == page.count(end) == 1
page = page.split(start)[0] + start + "\n" + "\n".join(markup) + "\n" + end + page.split(end)[1]
dest.write_text(page, encoding="utf-8")
print(n, "kart,", sum(len(v[-1]) for v in cards.values()), "adım,", page.count("<math "), "denklem")

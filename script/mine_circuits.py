#!/usr/bin/env python3
"""Counts the equivalent circuits that open-access papers write as a code, e.g. Rs(Qdl[RctW]), R(QR)(QR), R1+Q1/(R2+W1).

Usage:  python script/mine_circuits.py --cache <folder> [--papers N] [--update]
  Papers: Europe PMC search (QUERIES below); their texts come from the open-data bucket of PubMed Central. Only the
  paragraphs that mention circuits are kept, in <folder>/texts.jsonl; a second run reads only the papers that are missing.
  --papers N   only N papers, chosen at random (always the same ones)
  --update     replaces the rows of kind "text" in catalog/prior_sources.tsv; then run node script/build_priors.js
Each paper counts once per circuit. Notations: Boukamp and Autolab codes, codes with round brackets only (they alternate
series and parallel), operators (+ or - series, / // | || parallel) and impedance.py (R0-p(R1,C1)). Left out: a group
alone ("the (RQ) element"), pieces of longer codes, ratios, and what is not near words such as circuit, model or fit.
About 24000 papers: 10 minutes to read them, 10 s to find the codes. No external dependencies.
"""
import argparse, collections, json, os, random, re, sys, threading, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

QUERIES = ['"equivalent circuit" AND "impedance" AND OPEN_ACCESS:y', '"equivalent circuits" AND "impedance" AND OPEN_ACCESS:y',
           '("Nyquist plot" OR "Nyquist plots") AND ("charge transfer resistance" OR "constant phase element" OR "CPE") AND OPEN_ACCESS:y',
           '("equivalent circuit" OR "constant phase element") AND ("grain boundary" OR "grain boundaries") AND OPEN_ACCESS:y']
# codes that are misread in the texts of 2026-12-22 (looked up one by one)
DROP={'[(CLR)CLR]','(QQR)','[(LR)(LR)]','[(CLR)C]','[(LQ)LR]','[(R[QR])R]','[(QW)RW]','[(QR)(QR)QQ]','[(LR)CR]','(R[(CR)C])','[(CR)LQR]'}

# ---------------------------------------------------------------- codes
SUB=str.maketrans('₀₁₂₃₄₅₆₇₈₉ₙ','0123456789n')
# element token: head letter(s) + label. label must not itself start a second element unless brackets/operators separate; handled by the greedy list below
LAB=r"(?:sol(?:ution)?|ser(?:ies)?|SEI|sei|Sei|CEI|cei|film|coat(?:ing)?|corr?|pore?|po|pf|out(?:er)?|in(?:n(?:er)?|t(?:erface)?|terf)?|ads?|diff?|ox(?:ide)?|bulk|gb|GB|gi|grain|elec(?:trode)?|ele?|electrolyte|geo|total|tot|ohm|Ohm|Ω|ct|CT|dl|DL|HF|MF|LF|LLF|hf|mf|lf|hi|lo|anode|cathode|an|cat|ca|trans|rec|cell|mem|sub|bl|ss|sc|SC|hp|pp|sh|se|SE|SS|IF|Li|INT|SOL|(?<=R)S|[SPFBEDTAI](?![a-z])|[a-zΩ∞]|[0-9]{1,2}(?![0-9.]))"
EL=re.compile(r"(?:Z(?=_?[Ww]))?(CPE|Cpe|cpe|HN|Wo|Ws|WO|WS|R|C|L|Q|W|Zw|ZW|Z_w|G)(?:_|-)?((?:"+LAB+r"[._]?){0,2})('?)")
HEAD={'CPE':'Q','Cpe':'Q','cpe':'Q','Zw':'W','ZW':'W','Z_w':'W','WO':'Wo','WS':'Ws'}
class Bad(Exception): pass
def tok(s):
    out=[];i=0
    while i<len(s):
        c=s[i]
        if c in '([{': out.append('(' if c=='(' else '[');i+=1;continue
        if c in ')]}': out.append(')' if c==')' else ']');i+=1;continue
        if s.startswith('//',i) or s.startswith('||',i): out.append('/');i+=2;continue
        if c in '/|∥‖': out.append('/');i+=1;continue
        if c=='+': out.append('+');i+=1;continue
        if c in '-–—‐‑−': out.append('-');i+=1;continue
        if c==',': out.append(',');i+=1;continue
        if c in ' ·': i+=1;continue
        m=EL.match(s,i)
        if not m: raise Bad(s[i:i+6])
        h=HEAD.get(m[1],m[1]); lab=m[2]
        out.append(('e',h,lab));i=m.end()
    return out
def impy(s):
    """impedance.py: R0-p(R1,C1)-p(R2-Wo1,CPE1)"""
    s=s.strip(); i=0
    def ser(end):
        nonlocal i
        out=[]
        while i<len(s) and s[i] not in end:
            if s[i] in '-–−‐ ': i+=1;continue
            if s[i:i+2]=='p(':
                i+=2; br=[]
                while True:
                    br.append(ser(',)'))
                    if i>=len(s): raise Bad('unclosed')
                    i+=1
                    if s[i-1]==')': break
                out.append(norm('p',br)); continue
            m=EL.match(s,i)
            if not m: raise Bad('impy')
            out.append(HEAD.get(m[1],m[1])); i=m.end()
        if not out: raise Bad('empty')
        return norm('s',out)
    r=ser(''); return r
def norm(t,c):
    k=[]
    for x in c:
        if isinstance(x,tuple) and x[0]==t: k+=x[1]
        else: k.append(x)
    return k[0] if len(k)==1 else (t,k)
def parse(s):
    """Boukamp/Autolab code (brackets carry the meaning), or operator notation (+ or - series, / parallel, brackets only group)"""
    if re.search(r"(?:^|[-\s])p\(",s): return impy(s)
    T=tok(s); ops='/' in T; pos=0
    if ',' in T: raise Bad('list')
    # brackets around the whole code: text brackets when the code inside starts in series, e.g. (R(Q(RW)))
    def wrapped(T):
        if not T or T[0] not in ('(','['): return False
        d=0
        for i,x in enumerate(T):
            if x in ('(','['): d+=1
            elif x in (')',']'):
                d-=1
                if d==0: return i==len(T)-1
        return False
    while wrapped(T) and any(x in ('(','[') for x in T[1:]) and not ('[' in T[1:] and T[0]=='(' and not wrapped(T[1:-1]) and isinstance(T[1],tuple) and T[1][1]!='R'): T=T[1:-1]
    if ops:                      # R1+Q2/(R2+W2): '/' binds stronger; juxtaposition = series, weaker than '/'
        def expr(d):
            nonlocal pos
            ser=[]
            while pos<len(T) and T[pos] not in (')',']'):
                if T[pos] in ('+','-'): pos+=1;continue
                if T[pos]=='/': raise Bad('op')
                par=[atom(d)]
                while pos<len(T) and T[pos]=='/': pos+=1; par.append(atom(d))
                ser.append(norm('p',par) if len(par)>1 else par[0])
            if not ser: raise Bad('empty')
            return norm('s',ser)
        def atom(d):
            nonlocal pos
            if pos>=len(T): raise Bad('end')
            x=T[pos]
            if x in ('(','['):
                pos+=1; e=expr(d+1)
                if pos>=len(T): raise Bad('unclosed')
                pos+=1; return e
            if isinstance(x,tuple): pos+=1; return x[1]
            raise Bad('atom')
        r=expr(0)
        if pos!=len(T): raise Bad('rest')
        return r
    # bracket notation. ( ) parallel, [ ] or alternation of depth: codes with only round brackets alternate: R(Q(RW))
    square='[' in T
    if square:                   # [ ] = series only if they never stand directly inside a series, ( ) never inside a parallel
        st=['s']
        for x in T:
            if x in ('(','['):
                k='p' if x=='(' else 's'
                if k==st[-1]: square=False; break
                st.append(k)
            elif x in (')',']'):
                if len(st)>1: st.pop()
    def seq(d,close,kind):
        nonlocal pos
        out=[]
        while pos<len(T):
            x=T[pos]
            if x in (')',']'):
                if close is None: raise Bad('close')
                pos+=1; 
                if not out: raise Bad('empty')
                return norm(kind,out)
            pos+=1
            if x=='-': continue
            if x=='+':
                if kind=='p': raise Bad('+ in parallel')
                continue
            if x in ('(','['):
                if square: k='p' if x=='(' else 's'
                else: k='p' if kind=='s' else 's'
                out.append(seq(d+1,x,k))
            else: out.append(x[1])
        if close is not None: raise Bad('unclosed')
        return norm(kind,out)
    return seq(0,None,'s')
FIXED={'R','C','L','W'}
def canon(n):
    if isinstance(n,str): return n
    seen=set();k=[]
    for x in sorted(map(canon,n[1])):
        if x in FIXED:
            if x in seen: continue
            seen.add(x)
        k.append(x)
    if len(k)==1: return k[0]
    return ('(' if n[0]=='p' else '[')+''.join(k)+(')' if n[0]=='p' else ']')
def elems(n): return [n] if isinstance(n,str) else [e for x in n[1] for e in elems(x)]
def cands(p):
    """maximal balanced stretches that parse"""
    p=p.translate(SUB).replace('\xad',''); out=[]
    for m in re.finditer(r"(?<![A-Za-z0-9])(?=[\(\[]{0,3}(?:L|R|C|Q|W|G|Z|CPE|p\())",p):
        if out and m.start()<out[-1][1]: continue
        best=None; i=m.start(); dep=0; j=i
        while j<len(p) and j-i<130:
            c=p[j]
            if c in '([{': dep+=1
            elif c in ')]}':
                dep-=1
                if dep<0: break
            j+=1
            if dep==0 and (j==len(p) or not re.match(r"[a-z0-9_]",p[j])):
                s=p[i:j]
                if c==' ': continue
                if not re.search(r"[(\[/|∥‖]",s): 
                    continue
                try: t=parse(s)
                except Bad: 
                    if len(s)>60 and best is None: break
                    continue
                best=(i,j,s,t)
        if best: out.append(best)
    return out
NEAR=re.compile(r"circuit|equivalent|fitt?ed|fitting|\bmodel|Randles|simulat|EEC|EIS|config|CDC",re.I)
def ok(s,t,p,i,j):
    if not isinstance(t,tuple): return False
    e=elems(t); c=canon(t); s=s.strip()
    if len(e)<3 or len(e)>14 or 'R' not in e or '(' not in c: return False
    if re.search(r"\bLi\b|Ru/|Co/|/C\b|Lux|ChCl|Cu[LS( ]|CuL|Leg|[.]$|·",s): return False
    if '=' in p[max(0,i-3):i] or re.match(r"\s*[=]",p[j:j+3]): return False
    if not NEAR.search(p[max(0,i-160):j+110]): return False
    # a piece of a longer code
    if re.search(r"[)\]\-–—/|∥‖+]\s?$",p[max(0,i-3):i]) or re.match(r"\s?[(\[/|∥‖+]|[-–—][A-Z(]",p[j:j+3]): return False
    # one group only, e.g. "the (RCQ) element"
    if c[0]=='(' and c.count('(')+c.count('[')==1 and not re.search(r"//|[|]{1,2}|[∥‖]|circuit (?:model )?\(?$",p[max(0,i-20):j]): return False
    # single slashes: only operator codes such as R1+Q1/(R2+W1), not ratios or word lists
    if '/' in s and '//' not in s and not (re.search(r"[+]|\)\s?\(|\)[-–—]\(",s) and len(e)>=3): return False
    if 'G' in e and not re.search(r"Gerischer",p): return False
    return True

# ---------------------------------------------------------------- papers
WANT = re.compile(r'circuit|Randles|Warburg|\bCPE|constant[- ]phase|[\(\[][A-Za-z0-9_,]{0,12}[QCW][A-Za-z0-9_,]{0,6}[\(\[]|\((?:RQ|QR|RC|CR|RCPE)\)')

def search(path):
    if os.path.exists(path):
        with open(path, encoding='utf8') as f: return json.load(f)
    seen = {}
    for q in QUERIES:
        cursor = '*'
        while True:
            u = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?' + urllib.parse.urlencode(
                dict(query=q, format='json', pageSize=1000, cursorMark=cursor, resultType='lite'))
            with urllib.request.urlopen(u, timeout=120) as r: d = json.load(r)
            for x in d['resultList']['result']:
                if x.get('pmcid'): seen.setdefault(x['pmcid'], x.get('doi') or x['pmcid'])
            nxt = d.get('nextCursorMark')
            if not d['resultList']['result'] or not nxt or nxt == cursor: break
            cursor = nxt
        print(len(seen), 'papers after', q, flush=True)
    with open(path, 'w', encoding='utf8') as f: json.dump(seen, f)
    return seen

def fetch(keys, path, threads=48):
    lock, failed = threading.Lock(), []
    def one(k):
        text = None
        for attempt in range(3):
            try:
                with urllib.request.urlopen('https://pmc-oa-opendata.s3.amazonaws.com/%s.1/%s.1.txt' % (k, k), timeout=20) as r: text = r.read().decode('utf8', 'replace')
                break
            except urllib.error.HTTPError as e:
                if e.code == 404: text = ''; break
            except OSError: pass
            time.sleep(0.5 * (attempt + 1))
        if text is None: failed.append(k); return
        ps = []
        for line in text.splitlines():
            line = re.sub(r'\s+', ' ', line).strip()
            if line.lower() in ('references', 'bibliography'): break
            if 3 < len(line) < 20000 and WANT.search(line): ps.append(line)
        with lock: out.write(json.dumps({'id': k, 'p': ps}, ensure_ascii=False) + '\n')
    with open(path, 'a', encoding='utf8') as out, ThreadPoolExecutor(threads) as ex: list(ex.map(one, keys))
    if failed: print(len(failed), 'papers could not be read; run again to retry')

def codes(line):
    d = json.loads(line); found = {}
    for p in d['p']:
        for i, j, s, t in cands(p):
            if ok(s, t, p, i, j) and canon(t) not in DROP: found.setdefault(canon(t), re.sub(r'\s+', ' ', s).strip())
    return d['id'], found

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--cache', required=True); ap.add_argument('--papers', type=int); ap.add_argument('--update', action='store_true')
    a = ap.parse_args(); os.makedirs(a.cache, exist_ok=True)
    sys.stdout.reconfigure(encoding='utf8')
    ids = search(os.path.join(a.cache, 'papers.json')); keys = sorted(ids); random.Random(1).shuffle(keys)
    keys = keys[:a.papers] if a.papers else keys
    texts, have = os.path.join(a.cache, 'texts.jsonl'), set()
    if os.path.exists(texts):
        with open(texts, encoding='utf8') as f: have = {json.loads(l)['id'] for l in f}
    fetch([k for k in keys if k not in have], texts)
    want = set(keys)
    with open(texts, encoding='utf8') as f, ProcessPoolExecutor() as ex: found = {i: c for i, c in ex.map(codes, f, chunksize=100) if i in want}
    count = collections.Counter(c for v in found.values() for c in v)
    print(len(found), 'papers read,', sum(1 for v in found.values() if v), 'write a circuit as a code,', len(count), 'different circuits')
    for c, n in count.most_common(30): print(n, c, sep='\t')
    if a.update:
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'catalog', 'prior_sources.tsv')
        with open(path, encoding='utf8') as f: rows = f.read().splitlines()
        keep = [r for r in rows if r.startswith('#') or r.split('\t')[2:3] != ['text']]; top = [r for r in keep if r.startswith('#')]
        new = ['\t'.join((c, '1', 'text', ids[i], s)) for i in sorted(found) for c, s in sorted(found[i].items())]
        with open(path, 'w', encoding='utf8', newline='\n') as f: f.write('\n'.join(top + new + keep[len(top):]) + '\n')

if __name__ == '__main__': main()

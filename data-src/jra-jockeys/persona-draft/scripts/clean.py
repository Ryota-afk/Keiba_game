import re
def strip_templates(t):
    out=[];depth=0;i=0;n=len(t)
    while i<n:
        if t.startswith('{{',i): depth+=1;i+=2;continue
        if depth and t.startswith('}}',i): depth-=1;i+=2;continue
        if depth==0: out.append(t[i])
        i+=1
    return ''.join(out)
def clean(c):
    c=re.sub(r'<!--.*?-->','',c,flags=re.S)
    c=re.sub(r'<ref[^>/]*/>','',c)
    c=re.sub(r'<ref[^>]*>.*?</ref>','',c,flags=re.S)
    # keep simple templates like 生年月日? drop all
    c=strip_templates(c)
    c=re.sub(r'\{\|.*?\|\}','',c,flags=re.S)  # tables
    c=re.sub(r'\[\[(?:File|ファイル|画像|Image):[^\]]*\]\]','',c)
    c=re.sub(r'\[\[(?:[^\]|]*\|)?([^\]]*)\]\]',r'\1',c)
    c=re.sub(r'\[https?://\S+ ([^\]]*)\]',r'\1',c)
    c=re.sub(r"'{2,}",'',c)
    c=re.sub(r'<[^>]+>','',c)
    return c
def sections(c):
    """yield (heading_path, text) for cleaned text"""
    cur=['']; buf=[]; res=[]
    for line in c.split('\n'):
        m=re.match(r'^(=+)\s*(.*?)\s*=+\s*$',line)
        if m:
            res.append(('/'.join(cur),'\n'.join(buf))); buf=[]
            lv=len(m.group(1))-1
            cur=cur[:lv]+[m.group(2)] if lv>=1 else [m.group(2)]
            continue
        buf.append(line)
    res.append(('/'.join(cur),'\n'.join(buf)))
    return res
SKIP=re.compile(r'脚注|出典|関連項目|外部リンク|参考文献|注釈|主な騎乗馬|おもな騎乗馬|管理馬|厩舎所属者|調教師成績|著書|出演|テレビ|CM|連載|書籍|著作|代表騎乗馬|その他の騎乗馬|優勝馬|厩舎スタッフ')
def sentences(c):
    res=[]
    for h,txt in sections(clean(c)):
        if SKIP.search(h): continue
        for para in txt.split('\n'):
            para=para.strip().lstrip('*#:; ').strip()
            if not para: continue
            for s in re.split(r'(?<=。)',para):
                s=s.strip()
                if len(s)>=6: res.append((h,s))
    return res

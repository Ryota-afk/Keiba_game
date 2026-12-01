import sys,json,re
P='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/persona/'
allS=json.load(open(P+'sentences.json'))
pat=re.compile(sys.argv[1]); req=re.compile(sys.argv[2]) if len(sys.argv)>2 and sys.argv[2] else None
W=int(sys.argv[3]) if len(sys.argv)>3 else 50
names=sys.argv[4].split(',') if len(sys.argv)>4 else None
for n,ss in allS.items():
    if names and n not in names: continue
    out=[]
    for i,(h,s) in enumerate(ss):
        m=pat.search(s)
        if not m: continue
        if req and not req.search(s): continue
        a=max(0,m.start()-W); out.append(f'{i}:'+s[a:m.end()+W])
    if out: print('■'+n+' '+' / '.join(out))

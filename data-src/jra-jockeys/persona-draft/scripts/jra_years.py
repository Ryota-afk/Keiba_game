import re,json,glob,os,sys
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from fetch import jra_post
from common import *
d=glob.glob('/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/raw/*/')[0]
prof=json.load(open(OUT+'jra_profiles.json'))
bycname={v['cname'].replace('/','_'):k for k,v in prof.items()}
res={}
only=sys.argv[1:]
for f in sorted(glob.glob(d+'k_*.html')):
    c=os.path.basename(f)[2:-5]; name=bycname.get(c)
    if not name: continue
    if only and name not in only: continue
    raw=open(f,'rb').read().decode('cp932','replace')
    m=re.search(r"'(pw04kps1[^']+)'",raw)
    if not m: continue
    t=jra_post(m.group(1))
    t=re.sub(r'<script.*?</script>|<style.*?</style>','',t,flags=re.S)
    t=re.sub(r'<[^>]+>',' ',t); t=re.sub(r'\s+',' ',t)
    yrs={}
    for ym in re.finditer(r'(\d{4})年 成績一覧 種別 .*?平地 ((?:\d+ ){6})(\d+) .*?障害 ((?:\d+ ){6})(\d+)',t):
        y=int(ym.group(1))
        yrs[y]={'flat_w':int(ym.group(2).split()[0]),'flat_r':int(ym.group(3)),'jump_w':int(ym.group(4).split()[0]),'jump_r':int(ym.group(5))}
    res[name]=yrs
json.dump(res,open(P+('jra_years_test.json' if only else 'jra_years.json'),'w'),ensure_ascii=False)
for k,v in list(res.items())[:3]: print(k,min(v) if v else None,max(v) if v else None,len(v))

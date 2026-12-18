import re,json,glob,os,sys
sys.path.insert(0,os.path.dirname(__file__))
from common import *
d=glob.glob('/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/raw/*/')[0]
prof=json.load(open(OUT+'jra_profiles.json'))
bycname={v['cname'].replace('/','_'):k for k,v in prof.items()}
res={}
for f in glob.glob(d+'k_*.html'):
    c=os.path.basename(f)[2:-5]
    name=bycname.get(c)
    t=open(f,'rb').read().decode('cp932',errors='replace')
    t=re.sub(r'<script.*?</script>|<style.*?</style>','',t,flags=re.S)
    t=re.sub(r'<[^>]+>',' ',t); t=re.sub(r'\s+',' ',t)
    o={'cname':c}
    m=re.search(r'生年月日 (\d+)年',t); o['birth']=int(m.group(1)) if m else None
    m=re.search(r'体重 ([\d.]+)',t); o['weight']=float(m.group(1)) if m else None
    m=re.search(r'累計成績（([^）]*)）',t); o['cumnote']=m.group(1) if m else None
    t=t[m.start():] if m else t
    for lab in ['平地','障害','JRA合計']:
        m=re.search(lab+r' ((?:\d+ ){6})(\d+)',t)
        if m:
            nums=[int(x) for x in m.group(1).split()]
            o[lab]={'wins':nums[0],'rides':int(m.group(2))}
    res[name or c]=o
json.dump(res,open(P+'jra_cum.json','w'),ensure_ascii=False,indent=0)
print(len(res), sum(1 for v in res.values() if 'JRA合計' in v))
print([k for k in res if k.startswith('pw')][:5])

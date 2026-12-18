import urllib.request,urllib.parse,time,os,hashlib,re,json,sys
UA='research-script/1.0'
BASE='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/'
LOG=BASE+'out/fetch_log.txt'
_last=[0.0]
def post_k(cname):
  p=BASE+'raw/jra/k_'+cname.replace('/','_')+'.html'
  if os.path.exists(p): return open(p,'rb').read().decode('cp932',errors='replace')
  data=urllib.parse.urlencode({'cname':cname}).encode()
  for attempt in range(6):
    w=3-(time.time()-_last[0])
    if w>0: time.sleep(w)
    _last[0]=time.time()
    req=urllib.request.Request('https://www.jra.go.jp/JRADB/accessK.html',data=data,headers={'User-Agent':UA})
    try:
      with urllib.request.urlopen(req,timeout=30) as r: b=r.read(); code=r.status
    except urllib.error.HTTPError as e: code=e.code; b=None
    open(LOG,'a').write(f'{code}\tPOST https://www.jra.go.jp/JRADB/accessK.html cname={cname}\n')
    if code==200: break
    time.sleep(20*(attempt+1))
  if b is None: raise RuntimeError('jra fail '+cname)
  open(p,'wb').write(b)
  return b.decode('cp932',errors='replace')
def profile(cname):
  t=post_k(cname)
  s=re.sub(r'\s+',' ',re.sub(r'<[^>]+>',' ',t))
  g=lambda pat: (re.search(pat,s).group(1) if re.search(pat,s) else None)
  return {'cname':cname,'name':g(r'騎手情報 (?:引退 )?(\S+ \S+) （'),'kana':g(r'（([ァ-ヶー　 ]+)）'),
          'firstLicense':g(r'初免許年 (\d{4})年'),'firstRide':g(r'初騎乗 (\d{4}年\d+月\d+日)'),
          'retired':g(r'累計成績（(\d{4}年\d+月\d+日)引退）'),'affil':g(r'所属 (\S+) 所属厩舎')}

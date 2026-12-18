import urllib.request,urllib.parse,time,os,sys,json,hashlib
LOG='fetch_log.txt'
_last=[0]
def get(url):
  fn='raw/'+hashlib.md5(url.encode()).hexdigest()
  if os.path.exists(fn): return open(fn,encoding='utf-8',errors='replace').read()
  w=1.6-(time.time()-_last[0])
  if w>0: time.sleep(w)
  req=urllib.request.Request(url,headers={'User-Agent':'research-script/1.0'})
  try:
    with urllib.request.urlopen(req,timeout=60) as r: b=r.read()
    st='200'
  except urllib.error.HTTPError as e:
    b=b''; st=str(e.code)
  _last[0]=time.time()
  open(LOG,'a').write(f'{time.strftime("%H:%M:%S")} {st} {url}\n')
  enc='utf-8'
  if 'ahonoora' in url:
    try: t=b.decode('utf-8')
    except: t=b.decode('cp932',errors='replace')
  else: t=b.decode('utf-8',errors='replace')
  if st=='200': open(fn,'w',encoding='utf-8').write(t)
  return t
def wiki(title):
  u='https://ja.wikipedia.org/w/index.php?'+urllib.parse.urlencode({'title':title,'action':'raw'})
  return get(u)

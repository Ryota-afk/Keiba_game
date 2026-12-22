# 優駿達の蹄跡の重賞結果を、ゲーム側（tools/build-graded-races.mjs）と同じ条件で分類する
import gzip,json,re,unicodedata,collections
ROOT='/home/user/Keiba_game'
GRADE_RE=re.compile(r'[（(]\s*(?:[ＪJ]・)?(GI{1,3}|JpnI{1,3})\s*[）)]')
GMAP={'GI':'g1','GII':'g2','GIII':'g3','JpnI':'g1','JpnII':'g2','JpnIII':'g3'}
UNG=re.compile(r'[（(]\s*重賞\s*[）)]')
def strip_grade(n):
  m=GRADE_RE.search(n)
  if not m:
    u=UNG.search(n); b=(n[:u.start()]+' '+n[u.end():]) if u else n
    return re.sub(r'\s+',' ',b).strip(),None
  return re.sub(r'\s+',' ',n[:m.start()]+' '+n[m.end():]).strip(),GMAP[m.group(1)]
def is_jump(r):
  n=r.get('name') or ''
  return r.get('surface')=='jump' or '障害' in n or 'ジャンプ' in n or re.search(r'[ＪJ]・G',n) or re.search(r'm\s*（\s*障害',r.get('raw_head') or '')
def broken(r): return not r.get('name') or not r.get('date') or not r.get('course') or not r.get('distance') or r.get('parse_error') is not None
def nar(r):
  n=unicodedata.normalize('NFKC',r.get('name') or ''); return '南部杯' in n or n.startswith('JBC')
def kind(r):
  if broken(r): return 'broken'
  if r.get('isArab') or 'タマツバキ' in r['name']: return 'arab'
  if is_jump(r): return 'jump'
  if nar(r): return 'nar'
  return 'flat'
def g1like_names(y):
  g=json.load(open(f'{ROOT}/src/data/generated/gradedRaces.{y}.json'))
  return {x['name'] for x in g if x.get('g1Like')}, len(g)
def races():
  for y in range(1972,2025):
    gl,ng=g1like_names(y)
    raw=json.load(gzip.open(f'{ROOT}/data-src/ahonoora/{y}.json.gz'))
    nflat=0
    for r in raw:
      k=kind(r)
      tier=None
      if k=='flat':
        nflat+=1
        name,grade=strip_grade(r['name'])
        if y>=1984: tier=grade if grade in('g1','g2') else 'g3'
        else: tier='g1' if name in gl else 'g3'
      yield y,k,tier,r
    assert nflat==ng,(y,nflat,ng)

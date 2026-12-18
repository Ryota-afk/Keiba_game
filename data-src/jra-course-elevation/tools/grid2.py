import sys,glob,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from grid import load
def lum(c): return sum(c)
for p in sorted(glob.glob(sys.argv[1])):
    w,h,P=load(p)
    L=[[lum(P(x,y)) for x in range(w)] for y in range(h)]
    rows=[]
    for y in range(2,h-2):
        s=sum(1 for x in range(w) if L[y][x] < min(L[y-2][x],L[y+2][x])-25)
        if s>0.45*w: rows.append(y)
    y0,y1=min(rows),max(rows)
    cols=[]
    for x in range(2,w-2):
        s=sum(1 for y in range(y0+2,y1-1) if L[y][x] < min(L[y][x-2],L[y][x+2])-25)
        if s>0.5*(y1-y0-3): cols.append(x)
    print(os.path.basename(p),w,h,'rows',rows,'cols',cols)

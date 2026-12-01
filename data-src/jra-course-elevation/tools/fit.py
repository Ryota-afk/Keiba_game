import json
def lsq(pairs):
    n=len(pairs); sx=sum(p for p,_ in pairs); sy=sum(v for _,v in pairs)
    sxx=sum(p*p for p,_ in pairs); sxy=sum(p*v for p,v in pairs)
    a=(n*sxy-sx*sy)/(n*sxx-sx*sx); b=(sy-a*sx)/n
    return a,b
if __name__=='__main__':
  C=json.load(open('tools/calib.json'))
  for k,c in C.items():
    ax,bx=lsq(c['x']); ay,by=lsq(c['y'])
    rx=max(abs(ax*p+bx-v) for p,v in c['x']); ry=max(abs(ay*p+by-v) for p,v in c['y'])
    ed=[(p,v,round(ax*p+bx-v,1)) for p,v in c['edge']]
    print(f"{k:24s} m/px={ax:.3f} resid_x={rx:.1f}m  m/py={ay:.4f} resid_y={ry:.3f}m edge_err={ed}")

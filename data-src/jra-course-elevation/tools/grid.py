import sys,glob,os
def load(p):
    d=open(p,'rb').read()
    # parse P6
    parts=[];i=0
    while len(parts)<4:
        while d[i:i+1].isspace(): i+=1
        if d[i:i+1]==b'#':
            while d[i:i+1]!=b'\n': i+=1
            continue
        j=i
        while not d[j:j+1].isspace(): j+=1
        parts.append(d[i:j]); i=j
    i+=1
    w,h=int(parts[1]),int(parts[2])
    px=d[i:]
    return w,h,lambda x,y: tuple(px[(y*w+x)*3:(y*w+x)*3+3])
def dark(c):
    r,g,b=c; return max(c)<170 and max(c)-min(c)<40
if __name__=='__main__':
    for p in sorted(glob.glob(sys.argv[1])):
        w,h,P=load(p)
        rows=[y for y in range(h) if sum(dark(P(x,y)) for x in range(w))>0.5*w]
        # plot vertical extent from rows
        y0,y1=(min(rows),max(rows)) if rows else (0,h-1)
        cols=[x for x in range(w) if sum(dark(P(x,y)) for y in range(y0,y1+1))>0.6*(y1-y0+1)]
        print(os.path.basename(p),w,h,'rows',rows,'cols',cols)

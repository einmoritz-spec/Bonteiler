"""Zeichnet das App-Symbol: ein Bon als glänzendes Band, in zwei Hälften geteilt (orange und hell).
Passend zum Symbol der Trainingsapp (Stil „Weich"). Braucht numpy und Pillow.
Aufruf: python3 tools/app-symbol.py icons"""
import sys
import numpy as np
from PIL import Image, ImageFilter
N=1024      # Leinwand
M=2*N       # Band doppelt so fein zeichnen, dann verkleinern (glatte Kanten)
rgb=lambda h: np.array([int(h[i:i+2],16) for i in (1,3,5)],float)/255
def rot(ax,deg):
    a=np.radians(deg);c,s=np.cos(a),np.sin(a)
    return np.array({'x':[[1,0,0],[0,c,-s],[0,s,c]],'y':[[c,0,s],[0,1,0],[-s,0,c]],'z':[[c,-s,0],[s,c,0],[0,0,1]]}[ax])
def profile(n, curl, wave, phase):
    """Seitenansicht des Bandes: oben eingerollt, unten geschwungen. Winkel über die Länge integriert."""
    s=np.linspace(0,1,n); L=3.2
    ang=wave*np.sin(2*np.pi*(s*1.05+phase))
    top=np.clip((.30-s)/.30,0,1); ang=ang+curl*top**1.25
    ang=ang-np.radians(48)*np.clip((s-.80)/.20,0,1)**1.4
    ds=L/n; y=-np.cumsum(np.cos(ang))*ds; z=np.cumsum(np.sin(ang))*ds
    k=int(.55*n); return s,y-y[k],z-z[k],ang
def ribbon(u0,u1,ramp,line,R,shift,curl=np.radians(-250),wave=.42,phase=.30,light=(-.55,.62,.70)):
    n,m=6400,2400
    s,y,z,ang=profile(n,curl,wave,phase); u=np.linspace(u0,u1,m); w=(u-u0)/(u1-u0)
    S,W=np.meshgrid(s,w,indexing='ij')
    P=np.stack([np.broadcast_to(u,(n,m)),np.broadcast_to(y[:,None],(n,m)),np.broadcast_to(z[:,None],(n,m))],-1)@R.T+np.array(shift)
    nor=np.stack([np.zeros(n),np.sin(ang),np.cos(ang)],-1)@R.T
    front=nor[:,2]>0; nn=np.where(front[:,None],nor,-nor)
    l=np.array(light)/np.linalg.norm(light); d=np.clip(nn@l,0,1); h=l+np.array([0,0,1]); h/=np.linalg.norm(h)
    sp=np.clip(nn@h,0,1)**26
    x=np.linspace(0,1,len(ramp)); v=np.clip((d-.18)/.80,0,1)
    base=np.stack([np.interp(v,x,ramp[:,c]) for c in range(3)],-1)
    base=np.where(front[:,None],base,base*np.array([.97,.86,.80]) if ramp[2,0]-ramp[2,2]>.3 else base*.90)
    col=np.broadcast_to(base[:,None,:],(n,m,3)).copy()
    # aufgedruckte Zeilen, nur auf der Vorderseite
    lw=.040
    for c,(a,b) in ((.47,(.20,.80)),(.585,(.20,.80)),(.70,(.20,.54))):
        ds=np.abs(S-c)*3.2; r=lw*3.2/2; du=np.maximum(np.maximum(a-W,W-b),0)*(u1-u0)
        hit=np.hypot(np.maximum(ds-0,0),du)<r
        col[hit]=col[hit]*(1-line[1])+line[0]*line[1]
    col=col+sp[:,None,None]*np.array([.26,.20,.16])
    e=np.clip(1-np.minimum(W,1-W)/.022,0,1)[...,None]; col=col+e*.13          # feine Lichtkante
    # Zackenrand unten, runde Ecke oben entfällt durch die Rolle
    zig=.968-.030*np.abs(((W*3)%1)*2-1); keep=S<zig
    sc=M*.268; px=(M/2+P[...,0]*sc).astype(int); py=(M/2-P[...,1]*sc).astype(int); pz=P[...,2]
    ok=keep&(px>=0)&(px<M)&(py>=0)&(py<M); idx=(py[ok]*M+px[ok]); o=np.argsort(pz[ok],kind='stable')
    img=np.zeros((M*M,3)); a=np.zeros(M*M); img[idx[o]]=np.clip(col[ok][o],0,1); a[idx[o]]=1
    return img.reshape(M,M,3),a.reshape(M,M)
blur=lambda a,r: np.asarray(Image.fromarray((np.clip(a,0,1)*255).astype('uint8')).filter(ImageFilter.GaussianBlur(r)),float)/255
def shadow(a,dx,dy,r): return blur(np.roll(np.roll(a,dy,0),dx,1),r)
over=lambda b,c,a: b*(1-a[...,None])+np.asarray(c)*a[...,None]
HOT=np.array([rgb(c) for c in ('#B83806','#D94812','#EC5A22','#F8773D','#FF9A63')])
PALE=np.array([rgb(c) for c in ('#98A59C','#BFC9C1','#DDE3DD','#ECF0EC','#F8FAF8')])
def layers():
    R=rot('z',4)@rot('x',17)@rot('y',-24)
    a=ribbon(.03,1.02,PALE,(rgb('#8D9A91'),.62),R,(.05,-.12,-.2),phase=.34)
    b=ribbon(-1.02,-.03,HOT,(rgb('#FFE9DD'),.92),R,(-.03,.16,.2),phase=.30)
    return a,b
def compose(ls,scale):
    g=(np.add.outer(np.arange(N)*.94,np.arange(N)*.34)/(1.28*N))[...,None]; bg=rgb('#EAEEEA')*(1-g)+rgb('#D1D8D2')*g
    ys,xs=np.nonzero(np.maximum(ls[0][1],ls[1][1])); cx,cy=(xs.min()+xs.max())/2/M-.5,(ys.min()+ys.max())/2/M-.5   # mittig setzen
    def fit(img,a):
        k=int(N*scale); pre=np.dstack([img*a[...,None],a]); 
        chans=[Image.fromarray((pre[...,c]*255).round().astype('uint8')).resize((k,k),Image.LANCZOS) for c in range(4)]
        out=[]
        for c in chans:
            f=Image.new('L',(N,N)); f.paste(c,(int((N-k)/2-cx*k),int((N-k)/2-cy*k))); out.append(np.asarray(f,float)/255)
        return np.dstack(out[:3]),out[3]
    ls=[fit(*l) for l in ls]; u=np.maximum(ls[0][1],ls[1][1])
    bg=over(bg,(1,1,1),shadow(u,-18,-20,22)*.85); bg=over(bg,rgb('#5F7166'),shadow(u,28,36,32)*.55)
    im=bg
    for i,(p,a) in enumerate(ls):
        if i: im=over(im,rgb('#4A2A18'),shadow(a,14,14,16)*.30*ls[0][1])
        im=p+im*(1-a[...,None])
    return Image.fromarray((np.clip(im,0,1)*255).astype('uint8'))
def rounded(im,r=.223):
    m=Image.new('L',(N*2,N*2)); from PIL import ImageDraw; ImageDraw.Draw(m).rounded_rectangle((0,0,N*2-1,N*2-1),int(N*2*r),fill=255)
    im=im.convert('RGBA'); im.putalpha(m.resize((N,N),Image.LANCZOS)); return im
if __name__=='__main__':
    out=sys.argv[1]; ls=layers()
    full=compose(ls,1.02); mask=compose(ls,.84)
    rounded(full).resize((512,512),Image.LANCZOS).save(f'{out}/bon-512.png')
    rounded(full).resize((192,192),Image.LANCZOS).save(f'{out}/bon-192.png')
    full.resize((180,180),Image.LANCZOS).save(f'{out}/bon-180.png')
    mask.resize((512,512),Image.LANCZOS).save(f'{out}/bon-512-maskable.png')

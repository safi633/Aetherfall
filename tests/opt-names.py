import sys,json
html=open(sys.argv[1]).read().split('\n')
for l in sys.stdin:
  if l.startswith('{'): print(l.strip());continue
  n,js=l.split(' ',1); d=json.loads(js); print(n,d['calls'],d['tris'],d['allocKBPerFrame'],d['cpu'])
  for a in d['allocTop']:
    kb,k=a.split(' ',1); fn,ln,col=k.rsplit(':',2); ln=int(ln); col=int(col)
    print('   ',kb,fn,ln, html[ln].strip()[:100] if ln>0 else '')

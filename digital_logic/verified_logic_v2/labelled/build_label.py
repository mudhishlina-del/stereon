import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
s = open('label_src.html').read()
for n in ('drone', 'crowd', 'speech'):
    s = s.replace('/*%s*/' % n.upper(), open('/home/claude/live/%s.b64' % n).read().strip())
open('label.html', 'w').write(s); print('label.html', len(s))

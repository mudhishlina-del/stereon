# Inlines the engine and the measured data into ONE self-contained file: lab.html
import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
src = open('lab_src.html').read()
eng = open('netlist_engine.js').read().replace('</', '<\\/')
dat = open('lab_data.js').read().replace('</', '<\\/')
out = src.replace('<script>/*ENGINE*/</script>', '<script>\n' + eng + '\n</script>').replace('<script>/*DATA*/</script>', '<script>\n' + dat + '</script>')
open('lab.html', 'w').write(out); print('lab.html', len(out), 'bytes')

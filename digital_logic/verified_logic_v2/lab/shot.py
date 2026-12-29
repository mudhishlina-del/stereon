import asyncio, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 1700, 'height': 1050})
        errs = []
        pg.on('console', lambda m: errs.append(m.text) if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
        await pg.goto('file://' + __import__('os').path.abspath('lab.html'))
        await pg.wait_for_timeout(800)
        for k in ['215', '215', '215', '215']:
            await pg.click(f'#ctl [data-k="{k}"]'); await pg.wait_for_timeout(250)
        await pg.wait_for_timeout(900)
        await pg.screenshot(path='shot_circuit.png', full_page=True)
        for v in ['faults', 'arch', 'journey', 'evidence']:
            await pg.click(f'#nav button[data-v="{v}"]'); await pg.wait_for_timeout(300)
            if v == 'faults':
                await pg.click('#fCampaign'); await pg.wait_for_timeout(4000)
            await pg.screenshot(path=f'shot_{v}.png', full_page=True)
        print('\n'.join(errs) or 'no console errors')
        await b.close()
asyncio.run(main())

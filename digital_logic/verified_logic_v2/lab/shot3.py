import asyncio, os
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 1600, 'height': 1000}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('file://' + os.path.abspath('lab.html')); await pg.wait_for_timeout(1200)
        await pg.click('#quiz [data-q="HIT1"]'); await pg.wait_for_timeout(200)
        await pg.screenshot(path='v3_play.png', full_page=True)
        await pg.click('#gDemo'); await pg.wait_for_timeout(300)
        for i in range(10): await pg.click('#lsStep'); await pg.wait_for_timeout(120)
        await pg.wait_for_timeout(700); await pg.screenshot(path='v3_clock.png', full_page=True)
        for l in range(1, 9):
            await pg.click(f'#levels [data-l="{l}"]'); await pg.wait_for_timeout(400)
            if l in (1, 2, 6, 8): await pg.screenshot(path=f'v3_level{l}.png', full_page=True)
        await pg.click('#nav button[data-v="challenge"]'); await pg.wait_for_timeout(400)
        await pg.screenshot(path='v3_challenge.png', full_page=True)
        for i in range(4):
            await pg.click(f'#chA [data-a="{i}"]'); await pg.wait_for_timeout(150)
            print('A', i, (await pg.inner_text('#chA .verdict')).split('\n')[0])
        for st in ['IDLE', 'ALERT']:
            await pg.select_option('#chB [data-b="st"]', st); await pg.wait_for_timeout(150)
            vs = await pg.locator('#chB .verdict').all_inner_texts(); print('B', st, vs)
        await pg.screenshot(path='v3_challenge2.png', full_page=True)
        print(errs or 'no page errors'); await b.close()
asyncio.run(main())

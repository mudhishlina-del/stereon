import asyncio, os
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 1700, 'height': 1050}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('file://' + os.path.abspath('lab.html')); await pg.wait_for_timeout(600)
        # REPLAY exhibition day at 100x for a while, then inject a fault and continue
        await pg.click('.mode[data-mode="replay"]'); await pg.wait_for_timeout(300)
        await pg.select_option('#sessS', label='run-2026-12-03T06-28-38-963Z'); await pg.wait_for_timeout(200)
        await pg.select_option('#spdS', '100'); await pg.click('#playB'); await pg.wait_for_timeout(3500)
        await pg.click('#playB'); await pg.wait_for_timeout(300)
        await pg.screenshot(path='shot_replay.png')
        # inject: U-something net 'hit' stuck-at-0 via the fault table
        await pg.click('#nav button[data-v="faults"]')
        await pg.click('#fTable tr[data-i] >> text=hit stuck-at-0'); await pg.wait_for_timeout(200)
        await pg.click('#nav button[data-v="circuit"]'); await pg.select_option('#spdS', '20'); await pg.click('#playB'); await pg.wait_for_timeout(6000); await pg.click('#playB'); await pg.wait_for_timeout(500)
        await pg.screenshot(path='shot_fault.png')
        await pg.click('#nav button[data-v="journey"]'); await pg.click('#jSteps button[data-i="3"]'); await pg.wait_for_timeout(300); await pg.screenshot(path='shot_kmap.png', full_page=True)
        await pg.click('#nav button[data-v="evidence"]'); await pg.wait_for_timeout(300); await pg.screenshot(path='shot_evidence.png', full_page=True)
        print(errs or 'no page errors'); print(await pg.inner_text('#cExp'), '|', await pg.inner_text('#cDev'))
        await b.close()
asyncio.run(main())

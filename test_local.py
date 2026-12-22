#!/usr/bin/env python3
"""로컬 서버로 work/kyspc-prayer/index.html 을 띄워 모바일(390) / 데스크톱(1280) 화면과
실제 /exec 백엔드 연동(신청 → 취소)을 검증하고 스크린샷을 남긴다.

관리자 UI 테스트(PIN 로그인 · 기본 설정/기도제목 편집)는 환경변수 KYSPC_ADMIN_PIN 이 있을 때만 실행한다.

실행: KYSPC_ADMIN_PIN=<PIN> python3 work/kyspc-prayer/test_local.py
"""
import asyncio
import http.server
import os
import socketserver
import threading
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent
DOWN = ROOT.parent.parent / "downloads"
PORT = 8123
BASE = f"http://127.0.0.1:{PORT}/index.html"
DATE_TAG = "2026-12-22"
ADMIN_PIN = os.environ.get("KYSPC_ADMIN_PIN", "")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def log_message(self, *a):
        pass


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def start_server():
    srv = Server(("127.0.0.1", PORT), Handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    return srv


def collect_errors(page, bag):
    page.on("console", lambda m: bag.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: bag.append(f"pageerror: {e}"))


async def overflow_check(page):
    return await page.evaluate("""() => {
      const de = document.documentElement;
      const bad = [];
      const vw = window.innerWidth;
      document.querySelectorAll('body *').forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) {
          const cs = getComputedStyle(el);
          if (cs.position === 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') return;
          if (el.closest('.tabs') || el.closest('.modal-tabs')) return;
          bad.push(el.tagName + '.' + el.className + ' right=' + Math.round(r.right));
        }
      });
      return { scrollW: de.scrollWidth, innerW: vw, offenders: bad.slice(0, 8) };
    }""")


async def cancel_via_ui(page):
    await page.click("#boardBody .signup-row .s-cancel")
    await page.wait_for_function("document.querySelectorAll('#boardBody .signup-row').length === 0", timeout=30000)
    await page.wait_for_timeout(400)


async def admin_ui_tests(page):
    """관리자 모달: PIN 로그인 → 기본 설정 저장/복원 → 기도제목 추가/삭제 → 신청자 관리."""
    await page.click('.hero [data-act="admin-open"]')
    await page.fill("#adminPinInput", ADMIN_PIN)
    await page.click('[data-act="admin-login"]')
    await page.wait_for_selector("#adminPanel:not([hidden])", timeout=30000)
    await page.wait_for_timeout(500)
    await page.screenshot(path=str(DOWN / f"kyspc-prayer-admin-config-mobile-{DATE_TAG}.png"))
    await page.click('[data-atab="topics"]')
    await page.wait_for_timeout(400)
    await page.screenshot(path=str(DOWN / f"kyspc-prayer-admin-topics-mobile-{DATE_TAG}.png"))
    await page.click('[data-atab="signups"]')
    await page.wait_for_timeout(400)
    await page.screenshot(path=str(DOWN / f"kyspc-prayer-admin-signups-mobile-{DATE_TAG}.png"))
    print("admin modal overflow:", await overflow_check(page))

    # 기본 설정 저장(제목 변경→복원)
    await page.click('[data-atab="config"]')
    await page.fill('#cfgTitle', 'UI 설정 테스트')
    await page.click('[data-act="cfg-save"]')
    await page.wait_for_function("document.getElementById('heroTitle').textContent === 'UI 설정 테스트'", timeout=30000)
    print("config UI save ok, heroTitle:", await page.locator('#heroTitle').inner_text())
    await page.fill('#cfgTitle', '2026 중고등부 겨울 수련회 합심기도')
    await page.click('[data-act="cfg-save"]')
    await page.wait_for_function("document.getElementById('heroTitle').textContent === '2026 중고등부 겨울 수련회 합심기도'", timeout=30000)
    print("config restored via UI")

    # 기도제목 추가 → 삭제
    await page.click('[data-atab="topics"]')
    await page.fill('#topicNew', 'UI 테스트 기도제목')
    await page.click('[data-act="topic-add"]')
    await page.wait_for_function("document.getElementById('adminBody').innerText.includes('UI 테스트 기도제목')", timeout=30000)
    row = page.locator('#adminBody .arow', has_text='UI 테스트 기도제목').last
    await row.locator('[data-act="topic-del"]').click()
    await page.wait_for_function("!document.getElementById('adminBody').innerText.includes('UI 테스트 기도제목')", timeout=30000)
    print("topic add/delete via UI ok, topics:", await page.locator('#adminBody .arow').count())

    await page.click('.modal-head [data-act="admin-close"]')


async def main():
    srv = start_server()
    errors = []
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch()

            # ── 1) 모바일 390×844 : 초기 화면 ──
            ctx = await browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                            is_mobile=True, has_touch=True)
            page = await ctx.new_page()
            collect_errors(page, errors)
            await page.goto(BASE, wait_until="domcontentloaded")
            await page.wait_for_selector("#topicsBody .topic-item", timeout=30000)
            await page.wait_for_timeout(1200)
            await page.screenshot(path=str(DOWN / f"kyspc-prayer-mobile-{DATE_TAG}.png"), full_page=True)
            print("mobile initial:", await page.locator("#totalCount").inner_text(),
                  "topics", await page.locator("#topicsBody .topic-item").count(),
                  "overflow", await overflow_check(page))

            # ── 2) 신청 흐름 (실제 /exec) ──
            await page.fill("#nameInput", "UI테스트")
            await page.click('#dateChips .chip[data-date="2026-12-27"]')
            await page.fill("#noteInput", "수련회 가운데 주님의 임재를 구합니다")
            await page.click("#submitBtn")
            await page.wait_for_selector("#boardBody .signup-row .s-name", timeout=40000)
            await page.wait_for_timeout(600)
            print("after signup names:", await page.locator("#boardBody .signup-row .s-name").all_inner_texts(),
                  "toast:", await page.locator("#toast").inner_text())
            await page.screenshot(path=str(DOWN / f"kyspc-prayer-signup-mobile-{DATE_TAG}.png"), full_page=True)

            # ── 3) 관리자 UI (PIN 은 환경변수로만) ──
            if ADMIN_PIN:
                await admin_ui_tests(page)
            else:
                print("skip admin UI tests (set KYSPC_ADMIN_PIN to run)")

            # ── 4) 본인 신청 취소 (UI 버튼) ──
            await cancel_via_ui(page)
            print("after cancel rows: 0, toast:", await page.locator("#toast").inner_text())
            await ctx.close()

            # ── 5) 데스크톱 1280 ──
            ctx2 = await browser.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=1)
            page2 = await ctx2.new_page()
            collect_errors(page2, errors)
            await page2.goto(BASE, wait_until="domcontentloaded")
            await page2.wait_for_selector("#topicsBody .topic-item", timeout=30000)
            await page2.wait_for_timeout(1200)
            await page2.screenshot(path=str(DOWN / f"kyspc-prayer-desktop-{DATE_TAG}.png"), full_page=True)
            print("desktop overflow:", await overflow_check(page2), "total:", await page2.locator("#totalCount").inner_text())
            await ctx2.close()
            await browser.close()
    finally:
        srv.shutdown()

    print("console/page errors:", errors)


if __name__ == "__main__":
    asyncio.run(main())

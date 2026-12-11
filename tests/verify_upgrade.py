import csv
import os
import tempfile
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO, StringIO
from pathlib import Path
from threading import Thread

from openpyxl import Workbook
from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "index.html"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        if self.path.startswith("/api/"):
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{}')
        else:
            super().do_GET()

    def log_message(self, *args):
        pass


def workbook_bytes():
    book = Workbook()
    sheet = book.active
    sheet.append(["日期", "收支类型", "金额", "分类", "备注"])
    sheet.append(["2026-12-11", "支出", 24.5, "", "买药"])
    sheet.append(["2026-12-11", "支出", 50, "", "手机耳机"])
    sheet.append(["2026-12-11", "支出", 30, "", "未知商户"])
    stream = BytesIO()
    book.save(stream)
    return stream.getvalue()


server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True, executable_path=os.environ.get("MYCOST_BROWSER"))
    page = browser.new_page(accept_downloads=True, viewport={"width": 1360, "height": 900})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(os.environ.get("MYCOST_URL", f"http://127.0.0.1:{server.server_port}/"))
    page.locator("#auth-guest:not([disabled])").wait_for()
    page.locator("#auth-guest").click()
    page.locator("#import-button").click()
    page.locator("#bill-file").set_input_files({"name": "账单.xlsx", "mimeType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "buffer": workbook_bytes()})
    page.locator("#import-preview").wait_for(state="visible")
    assert "可导入 3 笔" in page.locator("#preview-stats").inner_text()
    assert "医疗健康" in page.locator("#preview-list").inner_text()
    assert "数码家电" in page.locator("#preview-list").inner_text()
    page.locator("#preview-list select").nth(2).select_option("餐饮")
    assert page.locator("#preview-list select").nth(2).input_value() == "餐饮"
    page.locator("#preview-list select").nth(2).select_option("其他-未分类")
    page.locator("#confirm-import").click()
    page.locator("#category-chart summary").filter(has_text="其他-未分类").click()
    assert "未知商户" in page.locator("#category-chart .category-detail").filter(has_text="未知商户").inner_text()
    page.locator("#category-chart .category-item").filter(has_text="未知商户").get_by_role("button", name="编辑分类").click()
    page.locator("#entry-form [name=category]").select_option("购物")
    page.locator("#entry-form button[type=submit]").click()
    assert page.locator("#category-chart summary").filter(has_text="其他-未分类").count() == 0
    page.locator("#import-button").click()
    page.locator("#bill-file").set_input_files(str(ROOT / "samples" / "wechat-demo.csv"))
    page.locator("#import-preview").wait_for(state="visible")
    assert "可导入 3 笔" in page.locator("#preview-stats").inner_text()
    model_requests = []
    def mock_classify(route):
        data = json.loads(route.request.post_data)
        model_requests.append(data)
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"categories": ["餐饮"] + [None] * (len(data["items"]) - 1)}))
    page.route("**/api/classify", mock_classify)
    page.route("**/api/classify/status", lambda route: route.fulfill(status=200, content_type="application/json", body='{"enabled":true}'))
    page.locator("#import-dialog [data-close]").last.click()
    page.locator("#import-button").click()
    page.locator("#bill-file").set_input_files(str(ROOT / "samples" / "wechat-demo.csv"))
    page.locator("#smart-classify:not([disabled])").wait_for()
    page.locator("#smart-classify").click()
    page.locator("#classify-status").get_by_text("已分析", exact=False).wait_for()
    assert model_requests and set(model_requests[0]["items"][0]) == {"type", "note"}
    assert page.locator("#preview-list select").first.input_value() == "餐饮"
    page.unroute("**/api/classify")
    page.locator("#import-dialog [data-close]").last.click()
    rows = list(csv.reader(StringIO((ROOT / "samples" / "alipay-demo.csv").read_text(encoding="utf-8"))))
    book = Workbook(); sheet = book.active
    for row in rows:
        sheet.append(row)
    stream = BytesIO(); book.save(stream)
    page.locator("#import-button").click()
    page.locator("#bill-file").set_input_files({"name": "支付宝账单.xlsx", "mimeType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "buffer": stream.getvalue()})
    page.locator("#import-preview").wait_for(state="visible")
    assert "可导入 2 笔" in page.locator("#preview-stats").inner_text()
    page.locator("#import-dialog [data-close]").last.click()
    page.locator("#calculator-button").click()
    page.locator("[data-pay-mode=daily]").click()
    page.locator("#calc-pay").fill("180")
    page.locator("#calc-meal").fill("15")
    page.locator("#calc-transport").fill("10")
    page.locator("#calc-housing").fill("220")
    assert page.locator("#calc-daily").inner_text() == "¥215.00"
    assert page.locator("#calc-hourly").inner_text() == "¥26.88"
    assert page.evaluate("workCounts(new Date(2026, 11, 5, 14), 22, false, false).todayNormal") is False
    assert page.evaluate("workCounts(new Date(2026, 11, 5, 14), 22, false, true).todayExtra") is True
    page.screenshot(path=str(Path(tempfile.gettempdir()) / "mycost-upgrade-desktop.png"), full_page=True)
    with page.expect_download() as download_info:
        page.locator("#calc-screenshot").click()
    assert download_info.value.suggested_filename.endswith(".png")
    page.locator("#calculator-dialog [data-close]").last.click()
    page.set_viewport_size({"width": 390, "height": 844})
    page.locator("#calculator-button").click()
    assert page.locator("#calculator-dialog").is_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.screenshot(path=str(Path(tempfile.gettempdir()) / "mycost-upgrade-mobile.png"), full_page=True)
    assert not errors, errors
    print("PASS xlsx import, classification detail/edit, daily benefits, screenshot, mobile, no JS errors")
    browser.close()
server.shutdown()

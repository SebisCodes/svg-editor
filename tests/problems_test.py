"""The problems above the code: the list of errors and notes, the exact place of each in the code.

Start the editor first (php -S 127.0.0.1:8093 -t src src/php/router.php), then:
    python3 tests/problems_test.py

  - each broken drawing lists its problems with "Line L, column C" and a plain message, and the
    marks layer draws a wavy line under exactly the text of each problem; a click on a problem
    selects that text in the code;
  - errors keep the last working view on the canvas (marked stale), notes on values leave the
    canvas editable; the example drawing has no problem and no box;
  - a drawing without the SVG namespace offers "Add xmlns", which adds it;
  - the list is translated on the German page, and at 390 px the box fits the screen.
Needs Playwright for Python and Google Chrome.
"""
import os
import sys

from playwright.sync_api import sync_playwright

EDITOR_URL = os.environ.get('EDITOR_URL', 'http://127.0.0.1:8093/')
HEAD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n'
# (name, code, [(kind, place, message, underlined text)]) - the list in order.
CASES = [
    ('element never closed', HEAD + '  <rect x="10" y="10" width="30" height="30">\n  <circle cx="50" cy="50" r="20"/>\n</svg>\n', [
        ('err', 'Line 2, column 3', '<rect> is not closed before </svg> - add </rect> first', '<rect x="10" y="10" width="30" height="30">')]),
    ('quote never closed', HEAD + '  <rect x="10 y="10" width="30" height="30"/>\n</svg>\n', [
        ('err', 'Line 2, column 11', 'The quote of x is never closed - add " at the end of its value', '"10')]),
    ('misspelled end tag', HEAD + '  <g>\n    <circle cx="50" cy="50" r="20"/>\n  </gg>\n</svg>\n', [
        ('err', 'Line 4, column 3', '</gg> does not match <g> - write </g>', '</gg>')]),
    ('values', HEAD + '  <path d="M 10 10 L 20 Q"/>\n  <rect x="abc" width="-5" height="30" fill="#12"/>\n  <use href="#missing"/>\n</svg>\n', [
        ('warn', 'Line 2, column 20', 'L needs 2 numbers - the path stops here', 'L 20'),
        ('warn', 'Line 3, column 12', 'x="abc" is no length - write a number, e.g. 10 or 10px', 'abc'),
        ('warn', 'Line 3, column 24', 'width="-5" is negative - use 0 or more', '-5'),
        ('warn', 'Line 3, column 46', 'fill="#12" is no color - write e.g. #1a73e8, red or none', '#12'),
        ('warn', 'Line 4, column 14', 'No element has the id "missing" - check the name after #', '#missing')]),
    ('references and entities', HEAD + '  <text>Fish & chips &nbsp;</text>\n  <circel r="3"/>\n</svg>\n', [
        ('err', 'Line 2, column 14', '& alone is not allowed - write &amp;', '&'),
        ('err', 'Line 2, column 22', '&nbsp; is an unknown entity - XML knows &lt; &gt; &amp; &quot; &apos;', '&nbsp;'),
        ('warn', 'Line 3, column 4', '<circel> is no SVG element - check its spelling', 'circel')]),
]
GERMAN = (HEAD + '  <rect x="10 y="10" width="30" height="30"/>\n  <rect width="-5" height="1"/>\n</svg>\n', [
    'Zeile 2, Spalte 11', 'Zeile 3, Spalte 16'])
results = []


def check_that(name, cond, info=''):
    """Record and print the result of one check.

    Args:
        name (str): what is checked.
        cond (object): the outcome; truthy passes.
        info (object): shown next to a failed check.

    Returns:
        None: the result goes into results.
    """
    results.append((name, bool(cond), info))
    print(('PASS ' if cond else 'FAIL ') + name + (('  -- ' + str(info)) if (info and not cond) else ''))


def open_editor(browser, query, width=1440):
    """Opens the editor and waits until it shows its drawing.

    Args:
        browser (Browser): the browser.
        query (str): the query string, e.g. "?lang=en".
        width (int): the width of the window.

    Returns:
        Page: the editor page.
    """
    page = browser.new_page(viewport={'width': width, 'height': 900})
    page.goto(EDITOR_URL + query, wait_until='load')
    page.wait_for_function('() => window.svgEditor && svgEditor.state.viewRoot')
    return page


def set_code(page, code):
    """Puts code into the editor and waits until it is read.

    Args:
        page (Page): the editor page.
        code (str): the code.

    Returns:
        None: the editor shows the code.
    """
    page.evaluate('code => svgEditor.setCode(code, { select: -1 })', code)
    page.wait_for_timeout(400)


def read_list(page):
    """Reads the problem list as the page shows it.

    Args:
        page (Page): the editor page.

    Returns:
        list[tuple[str, str, str]]: (kind class, place, message) of each problem.
    """
    return [tuple(item) for item in page.evaluate("""() => [...document.querySelectorAll('#code-error li')].map(item => [
        item.className, item.querySelector('.line-number').textContent, item.querySelector('.pr-row > span:last-child').textContent])""")]


def read_underlines(page):
    """Reads the wavy lines of the marks layer.

    Args:
        page (Page): the editor page.

    Returns:
        list[tuple[str, str]]: (class, underlined text) of each.
    """
    return [tuple(item) for item in page.evaluate("""() => [...document.querySelectorAll('#marks .underline')].map(line => [
        line.classList.contains('err') ? 'err' : 'warn', line.textContent])""")]


def check_cases(page):
    """Checks the list, the wavy lines and the selection of a click for every case.

    Args:
        page (Page): the editor page, in English.

    Returns:
        None: the results are recorded.
    """
    for name, code, expected in CASES:
        set_code(page, code)
        listed = read_list(page)
        check_that(f'{name}: the list', listed == [(kind, place, message) for kind, place, message, _ in expected], listed)
        check_that(f'{name}: the wavy lines', read_underlines(page) == [(kind, text) for kind, _, _, text in expected], read_underlines(page))
        has_error = any(kind == 'err' for kind, _, _, _ in expected)
        is_stale = page.evaluate("document.querySelector('#stage').classList.contains('stale')")
        check_that(f'{name}: the canvas is {"stale" if has_error else "editable"}', is_stale == has_error and (page.evaluate('!!svgEditor.state.error') == has_error))
        page.locator('#code-error [data-prob]').last.click()
        selected = page.evaluate("(() => { const field = document.querySelector('#code'); return field.value.slice(field.selectionStart, field.selectionEnd); })()")
        check_that(f'{name}: a click selects the exact text', selected == expected[-1][3], selected)


def check_example_and_fix(page):
    """Checks the example drawing (no box) and the button that adds the namespace.

    Args:
        page (Page): the editor page, in English.

    Returns:
        None: the results are recorded.
    """
    set_code(page, page.evaluate("async () => (await import('/js/samples.js')).START.code"))
    check_that('the example drawing has no problems', page.evaluate("document.querySelector('#code-error').hidden"))
    set_code(page, '<svg viewBox="0 0 10 10"><rect width="5" height="5"/></svg>')
    check_that('a drawing without xmlns offers "Add xmlns"', page.is_visible('#code-error [data-fix="xmlns"]'), read_list(page))
    page.click('#code-error [data-fix="xmlns"]')
    page.wait_for_timeout(400)
    check_that('"Add xmlns" adds the namespace and the error is gone', page.evaluate("document.querySelector('#code-error').hidden"))


def check_german_and_narrow(browser):
    """Checks the German list and the box at 390 px.

    Args:
        browser (Browser): the browser.

    Returns:
        None: the results are recorded.
    """
    page = open_editor(browser, 'de/', 390)
    page.evaluate("document.querySelector('[data-pane=\"code\"]').click()")
    set_code(page, GERMAN[0])
    page.wait_for_timeout(600)
    listed = read_list(page)
    check_that('German: the places', [place for _, place, _ in listed] == GERMAN[1], listed)
    check_that('German: the messages are translated', all(message and 'quote' not in message and 'negative' not in message for _, _, message in listed), listed)
    header = page.inner_text('#code-error .pr-header')
    check_that('German: the header is translated', 'Fehler' in header and 'Hinweis' in header and 'Ausblenden' in header, header)
    fits = page.evaluate("(() => { const box = document.querySelector('#code-error'); const rect = box.getBoundingClientRect(); return rect.right <= innerWidth + 0.5 && document.documentElement.scrollWidth <= innerWidth; })()")
    check_that('390 px: the box fits the screen', fits)
    page.close()


def main():
    """Runs every check and prints the summary.

    Returns:
        None: exits with status 1 on a failure.
    """
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True)
        page = open_editor(browser, '?lang=en')
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        check_cases(page)
        check_example_and_fix(page)
        check_german_and_narrow(browser)
        check_that('no script errors', not errors, errors)
        browser.close()
    failed = [name for name, passed, _ in results if not passed]
    print(f'\n{len(results) - len(failed)} passed, {len(failed)} failed')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()

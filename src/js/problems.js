/**
 * The problems above the code: the number of errors and notes, while there is an error the note
 * that the canvas shows the last working version (and the button that adds a missing namespace),
 * and a list that can be hidden, each problem with its line and column; a click (or Enter) on one
 * selects its range in the code.
 */

import { state, elements } from './state.js?v=3';
import { escapeText } from './xml.js?v=6';
import { formatProblemPlace, getProblemRange } from './problem-marks.js?v=1';
import { showCodeRange } from './code-view.js?v=9';

/** The most problems the list shows. */
const PROBLEMS_SHOWN = 60;

/**
 * Listens for clicks and keys on the problems.
 * @returns {void}
 */
export function startProblems() {
    elements.error.addEventListener('keydown', runProblemOnKey);
    elements.error.addEventListener('click', handleProblemClick);
}

/**
 * Draws the problems above the code; hidden when there are none.
 * @returns {void}
 */
export function renderProblems() {
    const problems = state.problems;
    const box = elements.error;
    if (!problems.length) { box.hidden = true; box.replaceChildren(); return; }
    const errorCount = problems.filter(problem => problem.kind === 'error').length;
    box.innerHTML = buildHeader(problems, errorCount) + (state.showProblems ? `<ul>${problems.slice(0, PROBLEMS_SHOWN).map(buildProblemItem).join('')}</ul>` : '');
    box.classList.toggle('only-warnings', !errorCount);
    box.hidden = false;
}

/**
 * Builds the header of the problems: the counts, the note on the canvas while there is an error,
 * the button that adds a missing namespace, and the button that hides or shows the list.
 * @param {import('./state.js').CodeProblem[]} problems - the problems.
 * @param {number} errorCount - how many of them are errors.
 * @returns {string} the header's HTML.
 */
function buildHeader(problems, errorCount) {
    const noteCount = problems.length - errorCount;
    const counts = [];
    if (errorCount) counts.push(`<b>${errorCount} ${errorCount === 1 ? 'error' : 'errors'}</b>`);
    if (noteCount) counts.push(`${noteCount} ${noteCount === 1 ? 'note' : 'notes'}`);
    const staleNote = errorCount ? '<span class="muted pr-note">The preview shows the last working version.</span>' : '';
    const fix = problems.some(problem => problem.fix === 'xmlns') ? '<button type="button" class="button small" data-fix="xmlns">Add xmlns</button>' : '';
    const toggle = `<button type="button" class="button small" data-toggle-probs>${state.showProblems ? 'Hide' : 'Show'}</button>`;
    return `<div class="pr-header"><span>${counts.join(' · ')}</span>${staleNote}${fix}${toggle}</div>`;
}

/**
 * Builds the list item of one problem.
 * @param {import('./state.js').CodeProblem} problem - the problem.
 * @param {number} index - its place in the list.
 * @returns {string} the item's HTML.
 */
function buildProblemItem(problem, index) {
    const isError = problem.kind === 'error';
    return `<li class="${isError ? 'err' : 'warn'}"><div class="pr-row" role="button" tabindex="0" data-prob="${index}"><span class="kind">${isError ? '✕' : '!'}</span>`
        + `<span class="line-number">${formatProblemPlace(state.code, problem.pos)}</span><span>${escapeText(problem.msg)}</span></div></li>`;
}

/**
 * Lets Enter and Space on a problem act as a click.
 * @param {KeyboardEvent} event - the key.
 * @returns {void}
 */
function runProblemOnKey(event) {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-prob]')) {
        event.preventDefault();
        event.target.click();
    }
}

/**
 * Handles a click on the problems: the toggle hides or shows the list, a problem selects its
 * range in the code (unless the click ends a selection of its text, made to copy it).
 * @param {MouseEvent} event - the click.
 * @returns {void}
 */
function handleProblemClick(event) {
    if (event.target.closest('[data-prob]') && String(getSelection())) return;
    if (event.target.closest('[data-toggle-probs]')) {
        state.showProblems = !state.showProblems;
        renderProblems();
        return;
    }
    const row = event.target.closest('[data-prob]');
    const problem = row ? state.problems[+row.dataset.prob] : null;
    if (!problem) return;
    const range = getProblemRange(state.code, problem.pos, problem.end);
    showCodeRange(range.start, range.end);
}

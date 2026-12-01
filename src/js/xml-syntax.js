/**
 * The syntax check of XML markup, shared by the XML and SVG editors: a tolerant scan that lists
 * every well-formedness problem it finds, each with its exact range in the code and a message that
 * says what is wrong and what to do, and reads on after each one.
 *
 * checkXmlSyntax() runs these steps:
 *   1. mark every character that XML leaves out (control characters, lone surrogates);
 *   2. walk the code from markup to markup: text with its references, comments, CDATA sections,
 *      processing instructions, the DOCTYPE, start tags with their attributes, end tags;
 *   3. keep a stack of the open elements: an end tag closes its element, an element left open
 *      inside it is marked at its start tag, a misspelled or stray end tag at itself, and an
 *      element still open at the end of the code at its start tag;
 *   4. mark what the shape of a document forbids: text around the root element, a second root
 *      element, a misplaced XML declaration or DOCTYPE, a document without a root element;
 *   5. give every element and attribute its namespace and mark every prefix that is not declared.
 * The scan works on strings only and runs in one pass over the code. The file holds one topic, the
 * rules of XML markup, and is longer than the guide value of 300 lines.
 */

/** The most problems one check lists. */
export const MAX_SYNTAX_PROBLEMS = 100;
/** The namespace of the prefix xml, declared in every document. */
const XML_NAMESPACE = 'http://www.w3.org/XML/1998/namespace';
/** The namespace of xmlns declarations. */
const XMLNS_NAMESPACE = 'http://www.w3.org/2000/xmlns/';
const PREDEFINED_ENTITIES = new Set(['lt', 'gt', 'amp', 'quot', 'apos']);
const NAME_START = 'A-Z_a-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}';
const NAME_REST = NAME_START + '\\-.0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040';
/** A name without a colon (NCName). */
const LOCAL_NAME = `[${NAME_START}][${NAME_REST}]*`;
/** An element or attribute name: a local name with at most one prefix. */
const QUALIFIED_NAME = new RegExp(`^${LOCAL_NAME}(?::${LOCAL_NAME})?$`, 'u');
/** The name of an entity. */
const PLAIN_NAME = new RegExp(`^[${NAME_START}:][${NAME_REST}:]*$`, 'u');
/** The target of a processing instruction: a name without a colon. */
const TARGET_NAME = new RegExp(`^${LOCAL_NAME}$`, 'u');
/** The target of a processing instruction as the scan reads it: up to white space or "?>". */
const TARGET_RUN = /[^\s?]*(?:\?(?!>)[^\s?]*)*/y;
/** The characters of a name as the scan reads it: everything up to a delimiter of markup. */
const NAME_RUN = /[^\s<>/="'&]*/y;
/** An end tag's name as the scan reads it. */
const END_NAME_RUN = /[^\s<>]*/y;
const SPACE_RUN = /[ \t\r\n]*/y;
/** A reference: a hexadecimal or decimal character reference, or an entity reference. */
const REFERENCE = /&(?:(#x)([0-9A-Fa-f]*)|(#)([0-9]*)|([^\s&;<>"'=/]*))(;?)/y;
/** The characters XML leaves out of a document. */
const FORBIDDEN_CHARACTER = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
/** White space of XML. */
const SPACE_CHARACTER = /[ \t\r\n]/;
/** The characters that end a name inside a tag. */
const NAME_DELIMITER = /[\s="'<>/]/;
const XML_DECLARATION = /^<\?xml\s+version\s*=\s*(["'])[0-9]\.[0-9]+\1(?:\s+encoding\s*=\s*(["'])[A-Za-z][A-Za-z0-9._-]*\2)?(?:\s+standalone\s*=\s*(["'])(?:yes|no)\3)?\s*\?>$/;
const BYTE_ORDER_MARK = '\uFEFF';
const COMMENT_START = '<!--';
const COMMENT_END = '-->';
const CDATA_START = '<![CDATA[';
const CDATA_END = ']]>';
const DOCTYPE_START = '<!DOCTYPE';
const INSTRUCTION_START = '<?';
const INSTRUCTION_END = '?>';
const DECLARATION_START = '<!';
const END_TAG_START = '</';
/** Characters after a broken character reference read as part of it, up to its ";". */
const REFERENCE_LOOKAHEAD = 16;
const HEX_DIGITS = 4;

/**
 * A problem the check found.
 * @typedef {Object} XmlSyntaxProblem
 * @property {number} pos - the offset of the first character of its range.
 * @property {number} end - the offset after the last character of its range (pos for an empty range).
 * @property {string} kind - "error".
 * @property {string} msg - what is wrong and what to do, in English.
 */

/**
 * An attribute as the check read it.
 * @typedef {Object} XmlSyntaxAttribute
 * @property {string} name - its name as written.
 * @property {number} nameStart - the offset of its name.
 * @property {number} nameEnd - the offset after its name.
 * @property {number} valStart - the offset of its value (inside the quotes).
 * @property {number} valEnd - the offset after its value.
 * @property {string} value - the value as written.
 * @property {string} [prefix] - its namespace prefix, "" without.
 * @property {string} [local] - its name without the prefix.
 * @property {?string} [uri] - its namespace, null when the prefix is not declared.
 */

/**
 * An element as the check read it.
 * @typedef {Object} XmlSyntaxElement
 * @property {string} name - its name as written.
 * @property {number} start - the offset of its "<".
 * @property {number} nameStart - the offset of its name.
 * @property {number} nameEnd - the offset after its name.
 * @property {number} tagEnd - the offset after its start tag.
 * @property {boolean} selfClose - true for <name/>.
 * @property {number} parent - the index of the element it is in, -1 for an element at the top.
 * @property {XmlSyntaxAttribute[]} attrs - its attributes in order.
 * @property {string} [prefix] - its namespace prefix, "" without.
 * @property {string} [local] - its name without the prefix.
 * @property {?string} [uri] - its namespace, null when the prefix is not declared.
 */

/**
 * What the check gives back.
 * @typedef {Object} XmlSyntaxResult
 * @property {XmlSyntaxProblem[]} problems - the problems, sorted by their place, at most MAX_SYNTAX_PROBLEMS.
 * @property {XmlSyntaxElement[]} elements - every element in document order.
 */

/**
 * The options of the check.
 * @typedef {Object} XmlSyntaxOptions
 * @property {?function(string): boolean} [isFilledLater] - tells whether a name or namespace prefix
 *     holds a template placeholder; such a name counts as valid and such a prefix as declared.
 */

/**
 * The state of one run of the check.
 * @typedef {Object} SyntaxScan
 * @property {string} code - the code.
 * @property {XmlSyntaxOptions} options - the options.
 * @property {number} index - where the next read starts.
 * @property {XmlSyntaxProblem[]} problems - the problems so far.
 * @property {XmlSyntaxElement[]} elements - the elements so far.
 * @property {number[]} stack - the indexes of the open elements, the outermost first.
 * @property {number} rootIndex - the index of the root element, -1 before it.
 * @property {Map<string, string>} lateEndTags - names of elements closed by an outer end tag, with that end tag's name.
 * @property {number} doctypeCount - the DOCTYPEs read so far.
 * @property {Set<string>} entities - the entities the DOCTYPE declares.
 * @property {boolean} isDtdExternal - true when the DOCTYPE reads entities from outside the code.
 * @property {Set<string>} attributeNames - the attribute names of the start tag being read.
 */

/**
 * Checks XML markup and lists its well-formedness problems (the steps in the header).
 * @param {string} code - the code.
 * @param {XmlSyntaxOptions} [options] - the options.
 * @returns {XmlSyntaxResult} the problems and the elements read.
 */
export function checkXmlSyntax(code, options = {}) {
    const scan = createSyntaxScan(code, options);
    checkCharacters(scan);
    while (scan.index < code.length) readNextPart(scan);
    checkOpenElements(scan);
    checkRootElement(scan);
    setNamespaces(scan);
    const problems = scan.problems.sort((first, second) => first.pos - second.pos).slice(0, MAX_SYNTAX_PROBLEMS);
    return { problems, elements: scan.elements };
}

/**
 * Creates the state of one run of the check.
 * @param {string} code - the code.
 * @param {XmlSyntaxOptions} options - the options.
 * @returns {SyntaxScan} the state at the start of the code.
 */
function createSyntaxScan(code, options) {
    return {
        code, options, index: 0, problems: [], elements: [], stack: [], rootIndex: -1,
        lateEndTags: new Map(), doctypeCount: 0, entities: new Set(), isDtdExternal: false, attributeNames: new Set(),
    };
}

/**
 * Adds a problem; past MAX_SYNTAX_PROBLEMS the scan reads on and adds nothing.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} pos - the start of the range.
 * @param {number} end - the end of the range.
 * @param {string} msg - the message.
 * @returns {void}
 */
function addProblem(scan, pos, end, msg) {
    if (scan.problems.length >= MAX_SYNTAX_PROBLEMS) return;
    scan.problems.push({ pos, end: Math.max(pos, end), kind: 'error', msg });
}

// --- Characters ---

/**
 * Marks every character that XML leaves out of a document (step 1).
 * @param {SyntaxScan} scan - the scan.
 * @returns {void}
 */
function checkCharacters(scan) {
    for (const match of scan.code.matchAll(FORBIDDEN_CHARACTER)) {
        const codePoint = match[0].charCodeAt(0).toString(16).toUpperCase().padStart(HEX_DIGITS, '0');
        addProblem(scan, match.index, match.index + 1, `The character U+${codePoint} is not allowed in XML - remove it`);
    }
}

/**
 * Tells whether a character reference stands for a character XML allows.
 * @param {number} codePoint - the code point.
 * @returns {boolean} true for tab, line feed, carriage return and the characters from space on, surrogates and U+FFFE/U+FFFF left out.
 */
function isXmlCharacter(codePoint) {
    return codePoint === 0x9 || codePoint === 0xA || codePoint === 0xD || (codePoint >= 0x20 && codePoint <= 0xD7FF)
        || (codePoint >= 0xE000 && codePoint <= 0xFFFD) || (codePoint >= 0x10000 && codePoint <= 0x10FFFF);
}

// --- Reading helpers ---

/**
 * Returns the run of a sticky pattern at a place.
 * @param {string} code - the code.
 * @param {number} at - the offset.
 * @param {RegExp} pattern - a sticky pattern that always matches (possibly empty).
 * @returns {string} the run.
 */
function getRunAt(code, at, pattern) {
    pattern.lastIndex = at;
    return pattern.exec(code)[0];
}

/**
 * Returns the offset after the white space at a place.
 * @param {string} code - the code.
 * @param {number} at - the offset.
 * @returns {number} the offset of the next character that is no white space.
 */
function getSpaceEnd(code, at) {
    return at + getRunAt(code, at, SPACE_RUN).length;
}

/**
 * Marks a name that is no element or attribute name of XML; a name that holds a template
 * placeholder is left to the filling.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} at - the offset of the name.
 * @param {string} name - the name.
 * @returns {void}
 */
function checkQualifiedName(scan, at, name) {
    if (scan.options.isFilledLater && scan.options.isFilledLater(name)) return;
    if (!QUALIFIED_NAME.test(name)) addProblem(scan, at, at + name.length, `"${name}" is not a valid XML name - names start with a letter or _ and have no spaces`);
}

// --- The walk over the code ---

/**
 * Reads the text up to the next "<" and the markup that starts there (step 2). Like every read
 * step it moves the scan on past what it read (a reader that consumes its input).
 * @param {SyntaxScan} scan - the scan; its index moves on.
 * @returns {void}
 */
function readNextPart(scan) {
    const { code } = scan;
    const tagStart = code.indexOf('<', scan.index);
    const textEnd = tagStart < 0 ? code.length : tagStart;
    if (textEnd > scan.index) checkText(scan, scan.index, textEnd);
    scan.index = tagStart < 0 ? code.length : readMarkup(scan, tagStart);
}

/**
 * Reads one piece of markup.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} tagStart - the offset of its "<".
 * @returns {number} the offset after it.
 */
function readMarkup(scan, tagStart) {
    const { code } = scan;
    if (code.startsWith(COMMENT_START, tagStart)) return readComment(scan, tagStart);
    if (code.startsWith(CDATA_START, tagStart)) return readCdata(scan, tagStart);
    if (code.startsWith(INSTRUCTION_START, tagStart)) return readInstruction(scan, tagStart);
    if (code.startsWith(DOCTYPE_START, tagStart)) return readDoctype(scan, tagStart);
    if (code.startsWith(DECLARATION_START, tagStart)) return readUnknownDeclaration(scan, tagStart);
    if (code.startsWith(END_TAG_START, tagStart)) return readEndTag(scan, tagStart);
    return readStartTag(scan, tagStart);
}

/**
 * Checks a run of text: outside the root element it must be white space; inside, its references
 * must be complete and known and "]]>" must be escaped.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} from - the offset of the text.
 * @param {number} to - the offset after it.
 * @returns {void}
 */
function checkText(scan, from, to) {
    if (!scan.stack.length) { checkTextOutsideRoot(scan, from, to); return; }
    checkReferences(scan, from, to);
    const text = scan.code.slice(from, to);
    for (let at = text.indexOf(CDATA_END); at >= 0; at = text.indexOf(CDATA_END, at + 1)) {
        addProblem(scan, from + at, from + at + CDATA_END.length, ']]> is not allowed in text - write ]]&gt;');
    }
}

/**
 * Marks text before or after the root element (step 4): only white space may stand there. The
 * range is the text's first line without its white space.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} from - the offset of the text.
 * @param {number} to - the offset after it.
 * @returns {void}
 */
function checkTextOutsideRoot(scan, from, to) {
    const { code } = scan;
    const first = code.slice(from, to).search(/\S/);
    if (first < 0) return;
    const start = from + first;
    const lineEnd = code.indexOf('\n', start);
    let end = lineEnd < 0 || lineEnd > to ? to : lineEnd;
    while (end > start && /\s/.test(code[end - 1])) end--;
    if (scan.rootIndex < 0) addProblem(scan, start, end, 'Text before the root element - put it inside the root element');
    else addProblem(scan, start, end, `Text after the root element - put it inside <${scan.elements[scan.rootIndex].name}>`);
}

/**
 * Checks every reference ("&…") in a run of text or an attribute value.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} from - the offset of the run.
 * @param {number} to - the offset after it.
 * @returns {void}
 */
function checkReferences(scan, from, to) {
    const text = scan.code.slice(from, to);
    for (let at = text.indexOf('&'); at >= 0; at = text.indexOf('&', at + 1)) checkReference(scan, from + at, to);
}

/**
 * Checks one reference: a lone "&", a reference without ";", a character reference to no
 * character of XML, an entity that neither XML nor the DOCTYPE declares.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} at - the offset of the "&".
 * @param {number} to - the offset after the run it is in.
 * @returns {void}
 */
function checkReference(scan, at, to) {
    const { code } = scan;
    REFERENCE.lastIndex = at;
    const match = REFERENCE.exec(code);
    const end = Math.min(at + match[0].length, to);
    const written = code.slice(at, end);
    if (match[1] || match[3]) { checkCharacterReference(scan, at, end, match); return; }
    const name = match[5];
    if (!name || !PLAIN_NAME.test(name)) { addProblem(scan, at, at + 1, '& alone is not allowed - write &amp;'); return; }
    if (!match[6]) { addProblem(scan, at, end, `${written} has no ; at its end - add ; or write &amp; for a plain &`); return; }
    if (PREDEFINED_ENTITIES.has(name) || scan.entities.has(name) || scan.isDtdExternal) return;
    addProblem(scan, at, end, `${written} is an unknown entity - XML knows &lt; &gt; &amp; &quot; &apos;`);
}

/**
 * Checks a character reference ("&#65;", "&#x41;").
 * @param {SyntaxScan} scan - the scan.
 * @param {number} at - the offset of the "&".
 * @param {number} end - the offset after what REFERENCE read.
 * @param {RegExpExecArray} match - the match of REFERENCE.
 * @returns {void}
 */
function checkCharacterReference(scan, at, end, match) {
    const digits = match[2] ?? match[4];
    const isHex = !!match[1];
    if (digits && match[6]) {
        if (isXmlCharacter(parseInt(digits, isHex ? 16 : 10))) return;
        addProblem(scan, at, end, `${scan.code.slice(at, end)} is no valid character reference - write &#65; or &#x41;`);
        return;
    }
    if (digits) { addProblem(scan, at, end, `${scan.code.slice(at, end)} has no ; at its end - add ;`); return; }
    const referenceEnd = getBrokenReferenceEnd(scan.code, end);
    addProblem(scan, at, referenceEnd, `${scan.code.slice(at, referenceEnd)} is no valid character reference - write &#65; or &#x41;`);
}

/**
 * Returns the end of a broken character reference: after its ";" when one follows soon without
 * white space or markup before it, else where the valid part ended.
 * @param {string} code - the code.
 * @param {number} from - the offset after the valid part ("&#" or "&#x").
 * @returns {number} the offset after the reference.
 */
function getBrokenReferenceEnd(code, from) {
    const semicolon = code.indexOf(';', from);
    if (semicolon < 0 || semicolon - from > REFERENCE_LOOKAHEAD || /[\s<>&"']/.test(code.slice(from, semicolon))) return from;
    return semicolon + 1;
}

// --- Comments, CDATA, processing instructions, declarations ---

/**
 * Reads a comment and marks "--" inside it.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} start - the offset of "<!--".
 * @returns {number} the offset after the comment, the end of the code when it is never closed.
 */
function readComment(scan, start) {
    const { code } = scan;
    const contentStart = start + COMMENT_START.length;
    const close = code.indexOf(COMMENT_END, contentStart);
    if (close < 0) {
        addProblem(scan, start, contentStart, 'The comment <!-- is never closed - add -->');
        return code.length;
    }
    for (let at = code.indexOf('--', contentStart); at >= 0 && at < close; at = code.indexOf('--', at + 2)) {
        addProblem(scan, at, at + 2, '-- is not allowed inside a comment - write - -');
    }
    return close + COMMENT_END.length;
}

/**
 * Reads a CDATA section, which belongs inside the root element.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} start - the offset of "<![CDATA[".
 * @returns {number} the offset after it, the end of the code when it is never closed.
 */
function readCdata(scan, start) {
    const { code } = scan;
    const openerEnd = start + CDATA_START.length;
    const close = code.indexOf(CDATA_END, openerEnd);
    if (!scan.stack.length) addProblem(scan, start, openerEnd, 'A CDATA section outside the root element - move it inside the root element');
    if (close >= 0) return close + CDATA_END.length;
    addProblem(scan, start, openerEnd, 'The CDATA section is never closed - add ]]>');
    return code.length;
}

/**
 * Reads a processing instruction: it needs a target name and "?>"; the target "xml" is the XML
 * declaration.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} start - the offset of "<?".
 * @returns {number} the offset after it, the end of the code when it is never closed.
 */
function readInstruction(scan, start) {
    const { code } = scan;
    const targetStart = start + INSTRUCTION_START.length;
    const target = getRunAt(code, targetStart, TARGET_RUN);
    const close = code.indexOf(INSTRUCTION_END, targetStart);
    if (!target) addProblem(scan, start, targetStart, '<? needs a name right after it, e.g. <?xml-stylesheet … ?>');
    else if (!TARGET_NAME.test(target)) addProblem(scan, targetStart, targetStart + target.length, `"${target}" is not a valid XML name - names start with a letter or _ and have no spaces`);
    if (close < 0) {
        addProblem(scan, start, targetStart + target.length, `The processing instruction <?${target} is never closed - add ?>`);
        return code.length;
    }
    const end = close + INSTRUCTION_END.length;
    if (target === 'xml') checkDeclaration(scan, start, end);
    return end;
}

/**
 * Checks the XML declaration: it stands at the very start (after a byte order mark at most) and
 * reads version, encoding and standalone in this order.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} start - the offset of "<?xml".
 * @param {number} end - the offset after its "?>".
 * @returns {void}
 */
function checkDeclaration(scan, start, end) {
    const isFirst = start === 0 || (start === 1 && scan.code[0] === BYTE_ORDER_MARK);
    if (!isFirst) { addProblem(scan, start, start + '<?xml'.length, 'The XML declaration <?xml … ?> must stand at the very start of the file - remove what is before it'); return; }
    if (!XML_DECLARATION.test(scan.code.slice(start, end))) addProblem(scan, start, end, 'The XML declaration is not valid - write <?xml version="1.0" encoding="UTF-8"?>');
}

/**
 * Reads the DOCTYPE: there is one at most, before the root element. It holds the root element's
 * name, an external identifier and an internal subset of declarations; the entities it declares
 * (and whether it reads more from outside) decide which entity references are known.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} start - the offset of "<!DOCTYPE".
 * @returns {number} the offset after it, the end of the code when it is never closed.
 */
function readDoctype(scan, start) {
    const { code } = scan;
    const openerEnd = start + DOCTYPE_START.length;
    scan.doctypeCount++;
    if (scan.doctypeCount > 1) addProblem(scan, start, openerEnd, 'A document has only one DOCTYPE - remove this one');
    else if (scan.rootIndex >= 0) addProblem(scan, start, openerEnd, 'The DOCTYPE must come before the root element - move it up');
    let at = getSpaceEnd(code, openerEnd);
    const name = getRunAt(code, at, /[^\s[\]>]*/y);
    if (!name || at === openerEnd) addProblem(scan, start, openerEnd, 'The DOCTYPE needs the name of the root element, e.g. <!DOCTYPE root>');
    at = readExternalId(scan, getSpaceEnd(code, at + name.length));
    if (code[at] === '[') at = readInternalSubset(scan, at + 1);
    at = getSpaceEnd(code, at);
    if (at >= code.length) {
        addProblem(scan, start, openerEnd, 'The DOCTYPE is never closed - add >');
        return code.length;
    }
    if (code[at] === '>') return at + 1;
    const close = code.indexOf('>', at);
    const end = close < 0 ? code.length : close;
    addProblem(scan, at, end, `${code.slice(at, end)} does not belong in the DOCTYPE - remove it`);
    return close < 0 ? code.length : close + 1;
}

/**
 * Reads the external identifier of a DOCTYPE (SYSTEM "…" or PUBLIC "…" "…"): the DTD then reads
 * entities from outside the code.
 * @param {SyntaxScan} scan - the scan; its entities count as external with an identifier.
 * @param {number} at - the offset after the name and its white space.
 * @returns {number} the offset after the identifier and its white space, at unchanged without one.
 */
function readExternalId(scan, at) {
    const { code } = scan;
    const keyword = code.startsWith('SYSTEM', at) ? 'SYSTEM' : code.startsWith('PUBLIC', at) ? 'PUBLIC' : '';
    if (!keyword) return at;
    scan.isDtdExternal = true;
    let next = getSpaceEnd(code, at + keyword.length);
    for (let literal = 0; literal < (keyword === 'PUBLIC' ? 2 : 1) && (code[next] === '"' || code[next] === "'"); literal++) {
        const close = code.indexOf(code[next], next + 1);
        next = getSpaceEnd(code, close < 0 ? code.length : close + 1);
    }
    return next;
}

/**
 * Reads the internal subset of a DOCTYPE: declarations, comments, processing instructions and
 * parameter entity references up to "]". The names of the entities it declares are noted; a
 * parameter entity reference may declare more, so every entity then counts as known.
 * @param {SyntaxScan} scan - the scan; its entities are added to.
 * @param {number} at - the offset after "[".
 * @returns {number} the offset after "]", the end of the code without one.
 */
function readInternalSubset(scan, at) {
    const { code } = scan;
    for (at = getSpaceEnd(code, at); at < code.length; at = getSpaceEnd(code, at)) {
        if (code[at] === ']') return at + 1;
        at = readSubsetPart(scan, at);
    }
    return code.length;
}

/**
 * Reads one part of an internal subset.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} at - the offset where the part starts.
 * @returns {number} the offset after it.
 */
function readSubsetPart(scan, at) {
    const { code } = scan;
    if (code.startsWith(COMMENT_START, at)) return getMarkEnd(code, COMMENT_END, at + COMMENT_START.length);
    if (code.startsWith(INSTRUCTION_START, at)) return getMarkEnd(code, INSTRUCTION_END, at + INSTRUCTION_START.length);
    if (code[at] === '%') {
        scan.isDtdExternal = true;
        const semicolon = code.indexOf(';', at);
        return semicolon < 0 ? code.length : semicolon + 1;
    }
    const keyword = /<!(ELEMENT|ATTLIST|ENTITY|NOTATION)\s/y;
    keyword.lastIndex = at;
    const match = keyword.exec(code);
    if (!match) {
        const end = getStrayEnd(code, at);
        addProblem(scan, at, end, `${code.slice(at, end)} does not belong in the DOCTYPE - remove it`);
        return end;
    }
    const end = findDeclarationClose(code, at + match[0].length);
    if (match[1] === 'ENTITY') {
        const entity = /\s*([^\s%>"']+)/y;
        entity.lastIndex = at + match[0].length;
        const name = entity.exec(code);
        if (name) scan.entities.add(name[1]);
    }
    return end;
}

/**
 * Returns the offset after a closing mark, or the end of the code without one.
 * @param {string} code - the code.
 * @param {string} mark - the closing mark.
 * @param {number} from - the offset to look from.
 * @returns {number} the offset after the mark.
 */
function getMarkEnd(code, mark, from) {
    const at = code.indexOf(mark, from);
    return at < 0 ? code.length : at + mark.length;
}

/**
 * Returns the offset after the ">" of a declaration in the internal subset, quoted literals skipped.
 * @param {string} code - the code.
 * @param {number} from - the offset after the declaration's keyword.
 * @returns {number} the offset after its ">", the end of the code without one.
 */
function findDeclarationClose(code, from) {
    for (let at = from; at < code.length; at++) {
        const character = code[at];
        if (character === '"' || character === "'") {
            const quoteEnd = code.indexOf(character, at + 1);
            if (quoteEnd < 0) return code.length;
            at = quoteEnd;
        } else if (character === '>') return at + 1;
    }
    return code.length;
}

/**
 * Returns the end of a part that does not belong in an internal subset: up to the next "<", "]"
 * or white space, at least one character on.
 * @param {string} code - the code.
 * @param {number} at - the offset of the part.
 * @returns {number} the offset after it.
 */
function getStrayEnd(code, at) {
    let end = at + 1;
    while (end < code.length && !/[\s<\]]/.test(code[end])) end++;
    return end;
}

/**
 * Reads markup that starts with "<!" and is no comment, CDATA section or DOCTYPE.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} start - the offset of "<!".
 * @returns {number} the offset after its ">", the end of the code without one.
 */
function readUnknownDeclaration(scan, start) {
    const { code } = scan;
    const word = getRunAt(code, start + DECLARATION_START.length, /[^\s<>]*/y);
    addProblem(scan, start, start + DECLARATION_START.length + word.length, `<!${word} is no comment, CDATA section or DOCTYPE - write <!-- … --> for a comment`);
    const close = code.indexOf('>', start);
    return close < 0 ? code.length : close + 1;
}

// --- Start tags and attributes ---

/**
 * Reads a start tag with its attributes; an element that is not self-closing stays open for its
 * content. A "<" without a name is text that should be escaped.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} start - the offset of the "<".
 * @returns {number} the offset after the start tag.
 */
function readStartTag(scan, start) {
    const { code } = scan;
    const name = getRunAt(code, start + 1, NAME_RUN);
    if (!name) {
        addProblem(scan, start, start + 1, '< must be followed by a tag name - write &lt; for a < in text');
        return start + 1;
    }
    checkQualifiedName(scan, start + 1, name);
    const parent = scan.stack.length ? scan.stack[scan.stack.length - 1] : -1;
    const element = { name, start, nameStart: start + 1, nameEnd: start + 1 + name.length, tagEnd: start + 1 + name.length, selfClose: false, parent, attrs: [] };
    readAttributes(scan, element);
    addElement(scan, element);
    return element.tagEnd;
}

/**
 * Adds a read element: the first one at the top is the root, a later one a second root.
 * @param {SyntaxScan} scan - the scan.
 * @param {XmlSyntaxElement} element - the element.
 * @returns {void}
 */
function addElement(scan, element) {
    const index = scan.elements.length;
    if (!scan.stack.length) {
        if (scan.rootIndex < 0) scan.rootIndex = index;
        else addProblem(scan, element.start, element.tagEnd, `<${element.name}> is a second root element - an XML document has one root; wrap both in one element`);
    }
    scan.elements.push(element);
    if (!element.selfClose) scan.stack.push(index);
}

/**
 * Reads the attributes of a start tag up to its ">" or "/>"; a "<" or the end of the code before
 * them leaves the tag without its end.
 * @param {SyntaxScan} scan - the scan.
 * @param {XmlSyntaxElement} element - the element; its attributes, tagEnd and selfClose are set.
 * @returns {void}
 */
function readAttributes(scan, element) {
    const { code } = scan;
    let at = element.nameEnd;
    scan.attributeNames.clear();
    for (;;) {
        const spaceStart = at;
        at = getSpaceEnd(code, at);
        const character = code[at];
        if (at >= code.length || character === '<') {
            addProblem(scan, element.start, element.nameEnd, `The tag <${element.name} is never closed with >`);
            element.tagEnd = at;
            return;
        }
        if (character === '>') { element.tagEnd = at + 1; return; }
        if (character === '/' && code[at + 1] === '>') { element.tagEnd = at + 2; element.selfClose = true; return; }
        at = readAttribute(scan, element, at, at > spaceStart);
    }
}

/**
 * Reads one attribute (or a character that does not belong in a tag).
 * @param {SyntaxScan} scan - the scan.
 * @param {XmlSyntaxElement} element - the element; the attribute is added to it.
 * @param {number} at - the offset of the attribute's name.
 * @param {boolean} hasSpace - true when white space stands before it.
 * @returns {number} the offset after what was read.
 */
function readAttribute(scan, element, at, hasSpace) {
    const { code } = scan;
    const name = getRunAt(code, at, NAME_RUN);
    if (!name) return readStrayInTag(scan, element, at);
    if (!hasSpace) addProblem(scan, at, at + name.length, `Add a space before the attribute ${name}`);
    checkQualifiedName(scan, at, name);
    const attribute = { name, nameStart: at, nameEnd: at + name.length, valStart: at + name.length, valEnd: at + name.length, value: '' };
    const equals = getSpaceEnd(code, attribute.nameEnd);
    if (code[equals] !== '=') {
        addProblem(scan, at, attribute.nameEnd, `${name} has no value - write ${name}="…"`);
        addAttribute(scan, element, attribute);
        return attribute.nameEnd;
    }
    const valueAt = getSpaceEnd(code, equals + 1);
    const quote = code[valueAt];
    const end = quote === '"' || quote === "'" ? readQuotedValue(scan, attribute, valueAt) : readUnquotedValue(scan, attribute, valueAt);
    addAttribute(scan, element, attribute);
    return end;
}

/**
 * Reads a character that does not belong in a tag: a quote, "=", "&" or "/" where a name should
 * start. A quoted text is read whole up to its closing quote on the same tag.
 * @param {SyntaxScan} scan - the scan.
 * @param {XmlSyntaxElement} element - the element of the tag.
 * @param {number} at - the offset of the character.
 * @returns {number} the offset after what was read.
 */
function readStrayInTag(scan, element, at) {
    const { code } = scan;
    const character = code[at];
    let end = at + 1;
    if (character === '"' || character === "'") {
        const close = code.indexOf(character, at + 1);
        const tagClose = code.slice(at, close < 0 ? code.length : close).search(/[<>]/);
        if (close >= 0 && tagClose < 0) end = close + 1;
    }
    addProblem(scan, at, end, `${code.slice(at, end)} does not belong in the tag <${element.name}> - remove it`);
    return end;
}

/**
 * Reads a quoted value. A quote that is never closed is marked from the quote to where its value
 * should end: before the ">" that ends the tag when a "<" follows inside the value, or before the
 * next attribute when the value ends with ` name=` and the quote is followed by a value.
 * @param {SyntaxScan} scan - the scan.
 * @param {XmlSyntaxAttribute} attribute - the attribute; its value is set.
 * @param {number} quoteAt - the offset of the opening quote.
 * @returns {number} the offset after the value (after its closing quote when it has one).
 */
function readQuotedValue(scan, attribute, quoteAt) {
    const { code } = scan;
    const quote = code[quoteAt];
    const close = code.indexOf(quote, quoteAt + 1);
    const valueEnd = getUnclosedValueEnd(code, quoteAt, close);
    if (valueEnd >= 0) {
        addProblem(scan, quoteAt, valueEnd, `The quote of ${attribute.name} is never closed - add ${quote} at the end of its value`);
        setAttributeValue(code, attribute, quoteAt + 1, valueEnd);
        return valueEnd;
    }
    const lessThan = code.slice(quoteAt + 1, close).indexOf('<');
    if (lessThan >= 0) addProblem(scan, quoteAt + 1 + lessThan, quoteAt + 2 + lessThan, '< is not allowed in an attribute value - write &lt;');
    checkReferences(scan, quoteAt + 1, close);
    setAttributeValue(code, attribute, quoteAt + 1, close);
    return close + 1;
}

/**
 * Returns where the value of a quote that is never closed should end, or -1 when the quote is closed.
 * @param {string} code - the code.
 * @param {number} quoteAt - the offset of the opening quote.
 * @param {number} close - the offset of the next same quote, -1 without one.
 * @returns {number} the offset where the value should end, -1 for a closed quote.
 */
function getUnclosedValueEnd(code, quoteAt, close) {
    const valueStart = quoteAt + 1;
    const value = code.slice(valueStart, close < 0 ? code.length : close);
    const lessThan = value.indexOf('<');
    const greaterThan = value.indexOf('>');
    if (close < 0) return valueStart + (greaterThan >= 0 && (lessThan < 0 || greaterThan < lessThan) ? greaterThan : lessThan >= 0 ? lessThan : value.length);
    if (lessThan >= 0 && greaterThan >= 0 && greaterThan < lessThan) return valueStart + greaterThan;
    if (!/[^\s>/]/.test(code[close + 1] || '')) return -1;
    const nextAttribute = findNextAttributeInValue(value);
    return nextAttribute < 0 ? -1 : valueStart + nextAttribute;
}

/**
 * Finds the next attribute at the end of a quoted value (` name=`), read backwards from the end,
 * so the time stays linear in the length of the value.
 * @param {string} value - the value between the quotes.
 * @returns {number} the offset of the white space before the name, -1 when the value does not end so.
 */
function findNextAttributeInValue(value) {
    let at = getSpaceStart(value, value.length);
    if (value[at - 1] !== '=') return -1;
    const nameEnd = getSpaceStart(value, at - 1);
    at = nameEnd;
    while (at > 0 && !NAME_DELIMITER.test(value[at - 1])) at--;
    if (at === nameEnd || at === 0 || !SPACE_CHARACTER.test(value[at - 1])) return -1;
    return getSpaceStart(value, at);
}

/**
 * Returns where the white space before an offset starts.
 * @param {string} text - the text.
 * @param {number} end - the offset after the white space.
 * @returns {number} the offset of the first character of the white space, end without any.
 */
function getSpaceStart(text, end) {
    let at = end;
    while (at > 0 && SPACE_CHARACTER.test(text[at - 1])) at--;
    return at;
}

/**
 * Reads a value written without quotes; it needs them.
 * @param {SyntaxScan} scan - the scan.
 * @param {XmlSyntaxAttribute} attribute - the attribute; its value is set.
 * @param {number} valueAt - the offset where the value starts.
 * @returns {number} the offset after the value.
 */
function readUnquotedValue(scan, attribute, valueAt) {
    const { code } = scan;
    let valueEnd = valueAt + getRunAt(code, valueAt, /[^\s<>"']*/y).length;
    if (valueEnd > valueAt && code[valueEnd - 1] === '/' && code[valueEnd] === '>') valueEnd--;
    if (valueEnd === valueAt) {
        addProblem(scan, attribute.nameStart, attribute.nameEnd, `${attribute.name} has no value - write ${attribute.name}="…"`);
        return valueAt;
    }
    const value = code.slice(valueAt, valueEnd);
    addProblem(scan, valueAt, valueEnd, `The value of ${attribute.name} needs quotes - write ${attribute.name}="${value}"`);
    setAttributeValue(code, attribute, valueAt, valueEnd);
    return valueEnd;
}

/**
 * Sets the value of an attribute from its range.
 * @param {string} code - the code.
 * @param {XmlSyntaxAttribute} attribute - the attribute; changed in place.
 * @param {number} from - the offset of the value.
 * @param {number} to - the offset after it.
 * @returns {void}
 */
function setAttributeValue(code, attribute, from, to) {
    attribute.valStart = from;
    attribute.valEnd = to;
    attribute.value = code.slice(from, to);
}

/**
 * Adds an attribute to its element; a name given a second time is marked there.
 * @param {SyntaxScan} scan - the scan.
 * @param {XmlSyntaxElement} element - the element.
 * @param {XmlSyntaxAttribute} attribute - the attribute.
 * @returns {void}
 */
function addAttribute(scan, element, attribute) {
    if (scan.attributeNames.has(attribute.name)) {
        addProblem(scan, attribute.nameStart, attribute.nameEnd, `The attribute ${attribute.name} is given twice in <${element.name}> - remove one`);
    }
    scan.attributeNames.add(attribute.name);
    element.attrs.push(attribute);
}

// --- End tags ---

/**
 * Reads an end tag: it holds the name and ">" only, and closes its element (step 3).
 * @param {SyntaxScan} scan - the scan.
 * @param {number} start - the offset of "</".
 * @returns {number} the offset after the end tag.
 */
function readEndTag(scan, start) {
    const { code } = scan;
    const nameStart = start + END_TAG_START.length;
    const name = getRunAt(code, nameStart, END_NAME_RUN);
    const at = getSpaceEnd(code, nameStart + name.length);
    if (!name) {
        const end = code[at] === '>' ? at + 1 : nameStart;
        addProblem(scan, start, end, '</ must be followed by the name of the element it closes');
        return end;
    }
    const end = readEndTagClose(scan, start, name, at);
    closeElement(scan, name, start, end);
    return end;
}

/**
 * Reads the ">" of an end tag and marks what stands before it or its absence.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} start - the offset of "</".
 * @param {string} name - the end tag's name.
 * @param {number} at - the offset after the name and the white space after it.
 * @returns {number} the offset after the end tag.
 */
function readEndTagClose(scan, start, name, at) {
    const { code } = scan;
    if (code[at] === '>') return at + 1;
    const greaterThan = code.indexOf('>', at);
    const lessThan = code.indexOf('<', at);
    if (greaterThan < 0 || (lessThan >= 0 && lessThan < greaterThan)) {
        addProblem(scan, start, start + END_TAG_START.length + name.length, `The end tag </${name} is never closed with >`);
        return at;
    }
    addProblem(scan, at, greaterThan, `The end tag </${name}> holds only its name - remove the rest`);
    return greaterThan + 1;
}

/**
 * Closes the element an end tag names. The elements left open inside it are marked at their start
 * tags; an end tag that matches no open element is marked as coming too late (its element was
 * closed by an outer end tag), as misspelled (the next end tag does not close the innermost
 * element either) or as stray.
 * @param {SyntaxScan} scan - the scan.
 * @param {string} name - the end tag's name.
 * @param {number} start - the offset of "</".
 * @param {number} end - the offset after the end tag.
 * @returns {void}
 */
function closeElement(scan, name, start, end) {
    const { stack, elements } = scan;
    let level = stack.length - 1;
    while (level >= 0 && elements[stack[level]].name !== name) level--;
    if (level >= 0) { closeElementsAbove(scan, level, name); return; }
    const late = scan.lateEndTags.get(name);
    if (late !== undefined) {
        scan.lateEndTags.delete(name);
        addProblem(scan, start, end, `</${name}> comes too late - move it in front of </${late}>`);
        return;
    }
    const innermost = stack.length ? elements[stack[stack.length - 1]] : null;
    if (innermost && findNextEndTagName(scan.code, end) !== innermost.name) {
        addProblem(scan, start, end, `</${name}> does not match <${innermost.name}> - write </${innermost.name}>`);
        stack.pop();
        return;
    }
    addProblem(scan, start, end, `</${name}> without an opening <${name}>`);
}

/**
 * Closes the element at a level of the stack and marks every element still open inside it.
 * @param {SyntaxScan} scan - the scan.
 * @param {number} level - the element's place in the stack.
 * @param {string} name - the end tag's name.
 * @returns {void}
 */
function closeElementsAbove(scan, level, name) {
    const { stack, elements } = scan;
    for (let place = stack.length - 1; place > level; place--) {
        const open = elements[stack[place]];
        addProblem(scan, open.start, open.tagEnd, `<${open.name}> is not closed before </${name}> - add </${open.name}> first`);
        scan.lateEndTags.set(open.name, name);
    }
    stack.length = level;
}

/**
 * Returns the name of the next end tag in the code.
 * @param {string} code - the code.
 * @param {number} from - the offset to look from.
 * @returns {?string} the name, null when no end tag follows.
 */
function findNextEndTagName(code, from) {
    const at = code.indexOf(END_TAG_START, from);
    return at < 0 ? null : getRunAt(code, at + END_TAG_START.length, END_NAME_RUN);
}

/**
 * Marks every element still open at the end of the code at its start tag (step 3).
 * @param {SyntaxScan} scan - the scan.
 * @returns {void}
 */
function checkOpenElements(scan) {
    for (const index of scan.stack) {
        const element = scan.elements[index];
        addProblem(scan, element.start, element.tagEnd, `<${element.name}> is never closed - add </${element.name}>`);
    }
}

/**
 * Marks a document without a root element (step 4).
 * @param {SyntaxScan} scan - the scan.
 * @returns {void}
 */
function checkRootElement(scan) {
    if (scan.rootIndex >= 0) return;
    if (!scan.code.trim()) addProblem(scan, 0, 0, 'The document is empty - an XML document needs one root element');
    else addProblem(scan, 0, 0, 'The document has no root element - add one');
}

// --- Namespaces ---

/**
 * The namespace declarations in scope while the elements are read in document order: for each
 * prefix ("" the default namespace) a stack of URIs, the innermost last, and the elements whose
 * declarations are in force, the innermost last.
 * @typedef {Object} NamespaceScope
 * @property {Map<string, string[]>} bindings - the URIs of each prefix.
 * @property {Array<{index: number, prefixes: string[]}>} open - the elements in force and the prefixes each declares.
 */

/**
 * Gives every element and attribute its prefix, local name and namespace, and marks each prefix
 * that no xmlns declaration in scope declares and an attribute given twice under two prefixes of
 * one namespace (step 5). The declarations are pushed when their element starts and taken back
 * when the walk leaves it, so the time stays linear in the size of the code.
 * @param {SyntaxScan} scan - the scan.
 * @returns {void}
 */
function setNamespaces(scan) {
    const scope = { bindings: new Map([['xml', [XML_NAMESPACE]], ['xmlns', [XMLNS_NAMESPACE]]]), open: [] };
    scan.elements.forEach((element, index) => {
        while (scope.open.length && scope.open[scope.open.length - 1].index !== element.parent) removeDeclarations(scope, scope.open.pop());
        scope.open.push({ index, prefixes: addDeclarations(scope, element) });
        setElementNamespace(scan, element, scope);
        for (const attribute of element.attrs) setAttributeNamespace(scan, attribute, scope);
        checkExpandedNames(scan, element);
    });
}

/**
 * Adds the xmlns declarations of an element to the scope.
 * @param {NamespaceScope} scope - the scope; changed in place.
 * @param {XmlSyntaxElement} element - the element.
 * @returns {string[]} the prefixes it declares.
 */
function addDeclarations(scope, element) {
    const prefixes = [];
    for (const attribute of element.attrs) {
        if (attribute.name !== 'xmlns' && !attribute.name.startsWith('xmlns:')) continue;
        const prefix = attribute.name === 'xmlns' ? '' : attribute.name.slice('xmlns:'.length);
        if (!scope.bindings.has(prefix)) scope.bindings.set(prefix, []);
        scope.bindings.get(prefix).push(attribute.value);
        prefixes.push(prefix);
    }
    return prefixes;
}

/**
 * Takes the declarations of an element back out of the scope.
 * @param {NamespaceScope} scope - the scope; changed in place.
 * @param {{prefixes: string[]}} entry - the element's entry with the prefixes it declared.
 * @returns {void}
 */
function removeDeclarations(scope, entry) {
    for (const prefix of entry.prefixes) scope.bindings.get(prefix).pop();
}

/**
 * Returns the URI a prefix stands for in the scope.
 * @param {NamespaceScope} scope - the scope.
 * @param {string} prefix - the prefix, "" for the default namespace.
 * @returns {string|undefined} the URI, undefined when no declaration is in force.
 */
function findNamespace(scope, prefix) {
    const uris = scope.bindings.get(prefix);
    return uris && uris.length ? uris[uris.length - 1] : undefined;
}

/**
 * Splits a name into its prefix and local name.
 * @param {string} name - the name as written.
 * @returns {{prefix: string, local: string}} the prefix ("" without) and the rest.
 */
function splitQualifiedName(name) {
    const colon = name.indexOf(':');
    return colon > 0 ? { prefix: name.slice(0, colon), local: name.slice(colon + 1) } : { prefix: '', local: name };
}

/**
 * Gives an element its namespace and marks its prefix when it is not declared.
 * @param {SyntaxScan} scan - the scan.
 * @param {XmlSyntaxElement} element - the element; changed in place.
 * @param {NamespaceScope} scope - the namespaces in scope at the element.
 * @returns {void}
 */
function setElementNamespace(scan, element, scope) {
    Object.assign(element, splitQualifiedName(element.name));
    element.uri = element.prefix ? findNamespace(scope, element.prefix) ?? null : findNamespace(scope, '') ?? '';
    if (element.uri === null) checkPrefix(scan, element.prefix, element.nameStart);
}

/**
 * Gives an attribute its namespace and marks its prefix when it is not declared. An attribute
 * without a prefix has no namespace.
 * @param {SyntaxScan} scan - the scan.
 * @param {XmlSyntaxAttribute} attribute - the attribute; changed in place.
 * @param {NamespaceScope} scope - the namespaces in scope at its element.
 * @returns {void}
 */
function setAttributeNamespace(scan, attribute, scope) {
    Object.assign(attribute, splitQualifiedName(attribute.name));
    attribute.uri = attribute.name === 'xmlns' ? XMLNS_NAMESPACE : attribute.prefix ? findNamespace(scope, attribute.prefix) ?? null : '';
    if (attribute.uri === null) checkPrefix(scan, attribute.prefix, attribute.nameStart);
}

/**
 * Marks an attribute whose prefix names the same namespace as another attribute of the element
 * with the same local name: the element then has that attribute twice.
 * @param {SyntaxScan} scan - the scan.
 * @param {XmlSyntaxElement} element - the element, its attributes with their namespaces.
 * @returns {void}
 */
function checkExpandedNames(scan, element) {
    const names = new Map();
    for (const attribute of element.attrs) {
        if (!attribute.prefix || !attribute.uri || attribute.prefix === 'xmlns') continue;
        const expanded = attribute.uri + ' ' + attribute.local;
        const earlier = names.get(expanded);
        if (earlier !== undefined && earlier !== attribute.name) addProblem(scan, attribute.nameStart, attribute.nameEnd, `The attribute ${attribute.name} is given twice in <${element.name}> - remove one`);
        if (earlier === undefined) names.set(expanded, attribute.name);
    }
}

/**
 * Marks a prefix that is not declared, unless it holds a template placeholder.
 * @param {SyntaxScan} scan - the scan.
 * @param {string} prefix - the prefix.
 * @param {number} at - the offset of the prefix.
 * @returns {void}
 */
function checkPrefix(scan, prefix, at) {
    if (scan.options.isFilledLater && scan.options.isFilledLater(prefix)) return;
    addProblem(scan, at, at + prefix.length, `The namespace prefix "${prefix}" is not declared - add xmlns:${prefix}="…"`);
}

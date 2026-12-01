//! Arabic PDF text fast path, compiled to WebAssembly.
//!
//! Port of `reorderVisualToLogicalArabic` from src/lib/pdf/arabic-bidi.ts, minus Unicode NFKC.
//! Lines where NFKC could change the result (leftover presentation forms, combining hamza/madda,
//! stacked marks, non-ASCII outside basic Arabic) are reported back so the caller falls back to
//! the TypeScript version. Everything else comes out byte-identical (checked by
//! tests/unit/arabic-wasm.test.ts against the TypeScript implementation).
//!
//! Memory protocol: JS writes UTF-16 into `input_ptr()`, calls `reorder(len)`, and reads
//! `output_ptr()[0..n]` when the return value n >= 0. A return of -1 means "use the JS path".
#![no_std]
#![no_main]

mod table;

const CAP: usize = 1 << 14; // 16k UTF-16 units per line, plenty for one PDF text run
static mut INPUT: [u16; CAP] = [0; CAP];
static mut OUTPUT: [u16; CAP * 2] = [0; CAP * 2];
static mut SCRATCH: [u16; CAP * 2] = [0; CAP * 2];

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! { core::arch::wasm32::unreachable() }

#[unsafe(no_mangle)]
pub extern "C" fn input_ptr() -> *mut u16 { core::ptr::addr_of_mut!(INPUT) as *mut u16 }
#[unsafe(no_mangle)]
pub extern "C" fn output_ptr() -> *const u16 { core::ptr::addr_of!(OUTPUT) as *const u16 }
#[unsafe(no_mangle)]
pub extern "C" fn capacity() -> u32 { CAP as u32 }

fn in_arabic(c: u16) -> bool {
    matches!(c, 0x0600..=0x06FF | 0x0750..=0x077F | 0x08A0..=0x08FF | 0xFB50..=0xFDFF | 0xFE70..=0xFEFF)
}
fn in_arabic_core(c: u16) -> bool { matches!(c, 0x0600..=0x06FF | 0xFB50..=0xFDFF | 0xFE70..=0xFEFF) }

/// JavaScript's `\s`.
fn is_space(c: u16) -> bool {
    matches!(c, 0x09..=0x0D | 0x20 | 0xA0 | 0x1680 | 0x2000..=0x200A | 0x2028 | 0x2029 | 0x202F | 0x205F | 0x3000 | 0xFEFF)
}
fn is_tashkeel(c: u16) -> bool { matches!(c, 0x064B..=0x0652 | 0x0670) }
fn is_combining(c: u16) -> bool {
    matches!(c, 0x0610..=0x061A | 0x064B..=0x065F | 0x0670 | 0x06D6..=0x06DC | 0x06DF..=0x06E4 | 0x06E7 | 0x06E8 | 0x06EA..=0x06ED)
}

fn lookup(c: u16) -> Option<&'static [u16]> {
    let t = &table::TABLE;
    let (mut lo, mut hi) = (0usize, t.len());
    while lo < hi {
        let mid = (lo + hi) / 2;
        if t[mid].0 == c { return Some(&t[mid].2[..t[mid].1 as usize]); }
        if t[mid].0 < c { lo = mid + 1 } else { hi = mid }
    }
    None
}

const INITIAL: [u16; 23] = [0xFE8B, 0xFE91, 0xFE97, 0xFE9B, 0xFE9F, 0xFEA3, 0xFEA7, 0xFEB3, 0xFEB7, 0xFEBB, 0xFEBF, 0xFEC3, 0xFEC7, 0xFECB, 0xFECF, 0xFED3, 0xFED7, 0xFEDB, 0xFEDF, 0xFEE3, 0xFEE7, 0xFEEB, 0xFEF3];
const FINAL: [u16; 39] = [0xFE82, 0xFE84, 0xFE86, 0xFE88, 0xFE8A, 0xFE8E, 0xFE90, 0xFE94, 0xFE96, 0xFE9A, 0xFE9E, 0xFEA2, 0xFEA6, 0xFEAA, 0xFEAC, 0xFEAE, 0xFEB0, 0xFEB2, 0xFEB6, 0xFEBA, 0xFEBE, 0xFEC2, 0xFEC6, 0xFECA, 0xFECE, 0xFED2, 0xFED6, 0xFEDA, 0xFEDE, 0xFEE2, 0xFEE6, 0xFEEA, 0xFEEE, 0xFEF0, 0xFEF2, 0xFEF6, 0xFEF8, 0xFEFA, 0xFEFC];

fn is_visual_run(s: &[u16]) -> bool {
    if s.len() <= 1 { return false; }
    let (first, last) = (s[0], s[s.len() - 1]);
    if matches!(first, 0xFE93 | 0xFE94 | 0x0629) && s[1..].iter().any(|&c| in_arabic_core(c)) { return true; }
    if INITIAL.contains(&last) { return true; }
    FINAL.contains(&first)
}

/// Characters whose NFKC form is themselves in every context we accept.
fn nfkc_stable(c: u16) -> bool {
    match c {
        0x09 | 0x0A | 0x0D | 0x20..=0x7E => true,
        0x0653..=0x0655 | 0x0675..=0x0678 => false,
        0x0600..=0x06FF => true,
        _ => false,
    }
}

/// Maps presentation forms into `out`; returns new length, or None if NFKC could alter the result.
fn map_checked(src: &[u16], out: &mut [u16]) -> Option<usize> {
    let mut n = 0;
    let mut prev_combining = false;
    for &c in src {
        let mapped: &[u16] = match lookup(c) { Some(m) => m, None => core::slice::from_ref(&c) };
        for &m in mapped {
            if !nfkc_stable(m) { return None; }
            let comb = is_combining(m);
            if comb && prev_combining { return None; } // canonical reordering could swap marks
            prev_combining = comb;
            if n >= out.len() { return None; }
            out[n] = m;
            n += 1;
        }
    }
    Some(n)
}

#[derive(Clone, Copy, PartialEq)]
enum Kind { Arabic, Space, Other }

#[unsafe(no_mangle)]
pub extern "C" fn reorder(len: u32) -> i32 {
    let len = len as usize;
    if len > CAP { return -1; }
    // SAFETY: single-threaded wasm; buffers are only touched inside this call.
    let (input, output, scratch) = unsafe {
        (&(&*core::ptr::addr_of!(INPUT))[..len], &mut *core::ptr::addr_of_mut!(OUTPUT), &mut *core::ptr::addr_of_mut!(SCRATCH))
    };
    if !input.iter().any(|&c| in_arabic(c)) {
        output[..len].copy_from_slice(input);
        return len as i32;
    }

    // Tokenise exactly like the TypeScript regex: Arabic runs | whitespace runs | other runs.
    let mut bounds: [(u32, u32, Kind, bool); 2048] = [(0, 0, Kind::Other, false); 2048];
    let mut nt = 0usize;
    let mut i = 0usize;
    let mut vote = 0u32;
    while i < len {
        // Same alternation order as the regex: Arabic run, else whitespace run (\s+, greedy), else other.
        let start = i;
        let k = if in_arabic(input[i]) { 0 } else if is_space(input[i]) { 1 } else { 2 };
        match k {
            0 => while i < len && in_arabic(input[i]) { i += 1 },
            1 => while i < len && is_space(input[i]) { i += 1 },
            _ => while i < len && !is_space(input[i]) && !in_arabic(input[i]) { i += 1 },
        }
        let tok = &input[start..i];
        let kind = if tok.iter().all(|&c| is_space(c)) { Kind::Space } else if k == 0 { Kind::Arabic } else { Kind::Other };
        let visual = kind == Kind::Arabic && is_visual_run(tok);
        if visual { vote += 1; }
        if nt >= bounds.len() { return -1; }
        bounds[nt] = (start as u32, i as u32, kind, visual);
        nt += 1;
    }

    if vote == 0 {
        return match map_checked(input, output) { Some(n) => n as i32, None => -1 };
    }

    // Visual order: walk tokens backwards; Arabic tokens are mapped then reversed by grapheme.
    let mut n = 0usize;
    for t in (0..nt).rev() {
        let (s, e, kind, _) = bounds[t];
        let tok = &input[s as usize..e as usize];
        if kind != Kind::Arabic {
            // NFKC is only applied to Arabic tokens on this path; other runs are copied verbatim.
            if n + tok.len() > output.len() { return -1; }
            output[n..n + tok.len()].copy_from_slice(tok);
            n += tok.len();
            continue;
        }
        let m = match map_checked(tok, scratch) { Some(m) => m, None => return -1 };
        // Reverse grapheme clusters (base + following tashkeel stay together).
        let mut end = m;
        while end > 0 {
            let mut start = end - 1;
            // find the base: a tashkeel attaches to the previous char unless it's at index 0
            while start > 0 && is_tashkeel(scratch[start]) { start -= 1; }
            let g = &scratch[start..end];
            if n + g.len() > output.len() { return -1; }
            output[n..n + g.len()].copy_from_slice(g);
            n += g.len();
            end = start;
        }
    }
    n as i32
}

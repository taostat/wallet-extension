//! Keeps secrets from outliving the calls that use them.
//!
//! bittensor-core wipes the secrets it holds (`Zeroizing`), but copies made along the way are
//! freed or left behind unwiped: wasm-bindgen's copies of arguments, temporary buffers, and values
//! moved through the stack. So every heap allocation is zeroed when it's freed, and the caller
//! wipes the stack between calls (`stackBounds`).

use core::alloc::{GlobalAlloc, Layout};
use core::sync::atomic::{compiler_fence, Ordering};
use std::alloc::System;
use wasm_bindgen::prelude::*;

/// Zeroes `len` bytes at `ptr`, in a way the compiler can't drop as dead stores
///
/// # Safety
/// `ptr..ptr + len` must be writable memory the caller owns.
unsafe fn wipe(ptr: *mut u8, len: usize) {
    for offset in 0..len {
        // SAFETY: within the range the caller owns
        unsafe { core::ptr::write_volatile(ptr.add(offset), 0) };
    }
    compiler_fence(Ordering::SeqCst);
}

struct ZeroOnFree;

// SAFETY: defers to the system allocator, only wiping blocks before giving them back
unsafe impl GlobalAlloc for ZeroOnFree {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        unsafe { System.alloc(layout) }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        unsafe { System.alloc_zeroed(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe {
            wipe(ptr, layout.size());
            System.dealloc(ptr, layout);
        }
    }
    // realloc's default allocates, copies and deallocates, so the old block is wiped too
}

#[global_allocator]
static ALLOCATOR: ZeroOnFree = ZeroOnFree;

extern "C" {
    // the stack's limits, defined by the linker (wasm-ld)
    static __stack_low: u8;
    static __stack_high: u8;
}

/// The module's stack, as `[low, high)` byte offsets in its memory. Between calls nothing on it is
/// live, so the caller zeroes it after each call to drop whatever secrets were moved through it.
#[wasm_bindgen(js_name = stackBounds)]
pub fn stack_bounds() -> Vec<u32> {
    // only the symbols' addresses are taken, never their contents
    let low = core::ptr::addr_of!(__stack_low) as usize;
    let high = core::ptr::addr_of!(__stack_high) as usize;
    vec![low as u32, high as u32]
}

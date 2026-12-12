mod bridge;

use aie_knowledge_boundary::Failure;
use bridge::Session;
use std::ffi::{c_char, CString};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::ptr;

type Owner = Option<Session>;

#[no_mangle]
extern "C" fn knowledge_new() -> *mut Owner {
    Box::into_raw(Box::new(None))
}

// The Node environment owns one handle. The synchronous shim never reenters JS while borrowed.
#[no_mangle]
unsafe extern "C" fn knowledge_dispatch(
    owner: *mut Owner,
    bytes: *const u8,
    len: usize,
) -> *mut c_char {
    let owner = unsafe { &mut *owner };
    let input = unsafe { std::slice::from_raw_parts(bytes, len) };
    let reply = catch_unwind(AssertUnwindSafe(|| {
        let result = serde_json::from_slice(input)
            .map_err(|_| Failure::Invalid)
            .and_then(|msg| bridge::dispatch(owner, msg));
        let encoded = serde_json::to_vec(&result).ok()?;
        Some(CString::new(encoded).ok()?.into_raw())
    }));
    if let Ok(Some(output)) = reply {
        return output;
    }
    let _ = catch_unwind(AssertUnwindSafe(|| *owner = None));
    ptr::null_mut()
}

#[no_mangle]
unsafe extern "C" fn knowledge_free(output: *mut c_char) {
    drop(unsafe { CString::from_raw(output) });
}

#[no_mangle]
unsafe extern "C" fn knowledge_destroy(owner: *mut Owner) {
    let _ = catch_unwind(AssertUnwindSafe(|| drop(unsafe { Box::from_raw(owner) })));
}

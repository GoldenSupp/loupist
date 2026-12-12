mod bridge;

use aie_knowledge_boundary::Failure;
use bridge::Session;
use std::ffi::{c_char, CString};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::ptr;
use std::sync::atomic::{AtomicI32, Ordering};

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
    revoked: *mut i32,
) -> *mut c_char {
    let owner = unsafe { &mut *owner };
    let input = unsafe { std::slice::from_raw_parts(bytes, len) };
    // The shim roots the aligned shared word for this call. Host writes are atomic only.
    let revoked = (!revoked.is_null()).then(|| unsafe { AtomicI32::from_ptr(revoked) });
    let reply = catch_unwind(AssertUnwindSafe(|| {
        let result = serde_json::from_slice(input)
            .map_err(|_| Failure::Invalid)
            .and_then(|msg| bridge::dispatch(owner, msg, revoked));
        let mut encoded = serde_json::to_vec(&result).ok()?;
        if revoked.is_some_and(|word| word.load(Ordering::SeqCst) != 0) {
            encoded = serde_json::to_vec(&Result::<(), _>::Err(Failure::Denied)).ok()?;
        }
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

// The core (packages/core) for the Apple apps: see apps/apple/core/src/lib.rs.
#pragma once
#include <stddef.h>
#include <stdint.h>

// Asks the function of the core called `name` with `len` bytes of UTF-8 JSON. Writes the answer's
// length to `answer_len` and returns the answer (UTF-8 JSON, never null) to give back with dg_free.
uint8_t *dg_ask(const char *name, const uint8_t *request, size_t len, size_t *answer_len);
// As dg_ask, with `len` bytes of any kind: a file that need not be text.
uint8_t *dg_ask_bytes(const char *name, const uint8_t *request, size_t len, size_t *answer_len);
// Gives an answer of dg_ask or dg_ask_bytes back, once.
void dg_free(uint8_t *answer, size_t len);

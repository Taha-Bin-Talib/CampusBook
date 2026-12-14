// Defines main() for the doctest runner. Every other file in tests/ only contains TEST_CASEs.
#define DOCTEST_CONFIG_IMPLEMENT_WITH_MAIN
#include "doctest.h"

TEST_CASE("test runner works (stub)") { CHECK(1 + 1 == 2); }

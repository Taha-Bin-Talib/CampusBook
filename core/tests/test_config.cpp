
#include "doctest.h"
#include "config.hpp"

#include <string>

TEST_CASE("default configuration values") {
    char arg0[] = "bookingd";
    char* argv[] = {arg0};

    Config config = parseArgs(1, argv);

    CHECK(config.socketPath == "/tmp/campusbook.sock");
    CHECK(config.workers == 4);
    CHECK(config.locking == true);
    CHECK(config.verbose == false);
}

TEST_CASE("socket argument changes socket path") {
    char arg0[] = "bookingd";
    char arg1[] = "--socket";
    char arg2[] = "/tmp/test.sock";
    char* argv[] = {arg0, arg1, arg2};

    Config config = parseArgs(3, argv);

    CHECK(config.socketPath == "/tmp/test.sock");
}

TEST_CASE("workers argument changes worker count") {
    char arg0[] = "bookingd";
    char arg1[] = "--workers";
    char arg2[] = "8";
    char* argv[] = {arg0, arg1, arg2};

    Config config = parseArgs(3, argv);

    CHECK(config.workers == 8);
}

TEST_CASE("no-locks disables locking") {
    char arg0[] = "bookingd";
    char arg1[] = "--no-locks";
    char* argv[] = {arg0, arg1};

    Config config = parseArgs(2, argv);

    CHECK(config.locking == false);
}

TEST_CASE("verbose enables verbose output") {
    char arg0[] = "bookingd";
    char arg1[] = "--verbose";
    char* argv[] = {arg0, arg1};

    Config config = parseArgs(2, argv);

    CHECK(config.verbose == true);
}

TEST_CASE("multiple arguments work together") {
    char arg0[] = "bookingd";
    char arg1[] = "--socket";
    char arg2[] = "/tmp/custom.sock";
    char arg3[] = "--workers";
    char arg4[] = "6";
    char arg5[] = "--no-locks";
    char arg6[] = "--verbose";

    char* argv[] = {arg0, arg1, arg2, arg3, arg4, arg5, arg6};

    Config config = parseArgs(7, argv);

    CHECK(config.socketPath == "/tmp/custom.sock");
    CHECK(config.workers == 6);
    CHECK(config.locking == false);
    CHECK(config.verbose == true);
}

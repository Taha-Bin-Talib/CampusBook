# CampusBook core (bookingd). Linux or WSL only.
CXX      := g++
CXXFLAGS := -std=c++17 -Wall -Wextra -Werror -pthread -Iinclude -isystem third_party
LDFLAGS  := -pthread

# main.cpp holds main() for the daemon, so it is kept out of the test binary.
LIB_SRC   := $(filter-out src/main.cpp,$(wildcard src/*.cpp))
TEST_SRC  := $(wildcard tests/*.cpp)
HAVE_MAIN := $(wildcard src/main.cpp)
HAVE_CTL  := $(wildcard tools/bookctl.cpp)

BUILD := build

.PHONY: all test tsan clean
all: $(if $(HAVE_MAIN),bookingd) $(if $(HAVE_CTL),bookctl)
	@$(if $(HAVE_MAIN),,echo "note: src/main.cpp not merged yet, skipping bookingd";)
	@$(if $(HAVE_CTL),,echo "note: tools/bookctl.cpp not merged yet, skipping bookctl";)

bookingd: src/main.cpp $(LIB_SRC) $(wildcard include/*.hpp)
	$(CXX) $(CXXFLAGS) -o $@ src/main.cpp $(LIB_SRC) $(LDFLAGS)

bookctl: tools/bookctl.cpp $(wildcard include/*.hpp)
	$(CXX) $(CXXFLAGS) -o $@ tools/bookctl.cpp $(LDFLAGS)

# Unit tests (doctest). Output binary: build/run_tests
$(BUILD)/run_tests: $(TEST_SRC) $(LIB_SRC) $(wildcard include/*.hpp)
	@mkdir -p $(BUILD)
	$(CXX) $(CXXFLAGS) -g -o $@ $(TEST_SRC) $(LIB_SRC) $(LDFLAGS)

test: $(BUILD)/run_tests
	./$(BUILD)/run_tests

# Same tests under ThreadSanitizer: reports data races at run time.
$(BUILD)/run_tests_tsan: $(TEST_SRC) $(LIB_SRC) $(wildcard include/*.hpp)
	@mkdir -p $(BUILD)
	$(CXX) $(CXXFLAGS) -fsanitize=thread -g -O1 -o $@ $(TEST_SRC) $(LIB_SRC) $(LDFLAGS)

tsan: $(BUILD)/run_tests_tsan
	./$(BUILD)/run_tests_tsan

clean:
	rm -rf $(BUILD) bookingd bookctl

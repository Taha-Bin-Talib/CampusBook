
#include "config.hpp"

#include <cstdlib>
#include <iostream>
#include <string>

void printUsage() {
    std::cerr << "Usage: bookingd [options]\n";
    std::cerr << "Options:\n";
    std::cerr << "  --socket PATH    Set socket path\n";
    std::cerr << "  --workers N      Set number of workers\n";
    std::cerr << "  --no-locks       Disable locking\n";
    std::cerr << "  --verbose        Enable verbose output\n";
    std::cerr << "  --help           Show this help message\n";
}

Config parseArgs(int argc, char** argv) {
    Config config;

    for (int i = 1; i < argc; i++) {
        std::string arg = argv[i];

        if (arg == "--socket") {
            if (i + 1 >= argc || argv[i + 1][0] == '\0' || argv[i + 1][0] == '-') {
                printUsage();
                std::exit(2);
            }
            config.socketPath = argv[++i];
        }
        else if (arg == "--workers") {
            if (i + 1 >= argc) {
                printUsage();
                std::exit(2);
            }

            std::string value = argv[++i];
            try {
                size_t pos = 0;
                int workers = std::stoi(value, &pos);

                if (pos != value.length() || workers <= 0) {
                    printUsage();
                    std::exit(2);
                }

                config.workers = workers;
            }
            catch (...) {
                printUsage();
                std::exit(2);
            }
        }
        else if (arg == "--no-locks") {
            config.locking = false;
        }
        else if (arg == "--verbose") {
            config.verbose = true;
        }
        else if (arg == "--help") {
            printUsage();
            std::exit(0);
        }
        else {
            printUsage();
            std::exit(2);
        }
    }

    return config;
}

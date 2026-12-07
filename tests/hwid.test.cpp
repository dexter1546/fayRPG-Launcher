#define main hwidProgramMain
#include "../native/fayhwid/fayhwid.cpp"
#undef main
#include <iostream>
#include <stdexcept>

void check(bool result, const char* message) { if (!result) throw std::runtime_error(message); }
int main(int argc, char** argv) {
    try {
        check(argc == 2, "expected cross-language hash required");
        check(componentHash("board", " board \t serial ") == argv[1], "Node/native component normalization differs");
        std::vector<BYTE> table(64, 0);
        DWORD length = 56;
        std::memcpy(table.data() + 4, &length, sizeof(length));
        table[8] = 1; table[9] = 8; // Truncated UUID field; later table data must not be read as UUID.
        table[18] = 4; table[19] = 4; // Truncated CPU field.
        table[24] = 127; table[25] = 4;
        Smbios sm;
        parseSmbios(table, sm);
        check(sm.uuid.empty() && sm.cpuId.empty(), "SMBIOS record boundary crossed");
        std::vector<BYTE> storage(128, 'x');
        auto* descriptor = reinterpret_cast<STORAGE_DEVICE_DESCRIPTOR*>(storage.data());
        descriptor->SerialNumberOffset = 64;
        check(parseDiskSerial(storage, (DWORD)storage.size()).empty(), "unterminated disk serial accepted");
        std::memcpy(storage.data() + 64, " disk-serial ", 13);
        storage[77] = 0;
        check(parseDiskSerial(storage, (DWORD)storage.size()) == "disk-serial", "valid disk serial rejected");
        descriptor->SerialNumberOffset = 129;
        check(parseDiskSerial(storage, 128).empty(), "out-of-range disk offset accepted");
        check(parseDiskSerial(storage, 10).empty(), "truncated disk descriptor accepted");
        std::cout << "Native HWID bounds and cross-language component hashes passed\n";
        return 0;
    } catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
}

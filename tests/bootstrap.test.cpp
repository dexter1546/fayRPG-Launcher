#define FAY_BOOTSTRAP_TEST
#include "../native/bootstrap/fayrpg.cpp"
#include <iostream>

std::wstring fixtureDir;
bool offline = false, failFiles = false;
bool testHttpGet(const std::wstring& url, std::vector<char>& out, size_t limit) {
    if (offline) return false;
    std::wstring rel = url.substr(std::wstring(L"https://fixture.test/").size());
    rel = rel.substr(0, rel.find(L'?'));
    if (failFiles && rel.find(L"files/") == 0) return false;
    for (auto& c : rel) if (c == L'/') c = L'\\';
    return readFile(fixtureDir + L"\\" + rel, out, limit);
}
void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}
std::vector<char> read(const std::wstring& path) {
    std::vector<char> data;
    require(readFile(path, data), "fixture read failed");
    return data;
}
std::string currentId() {
    auto data = read(g_installDir + L"\\current.txt");
    return std::string(data.begin(), data.end());
}
int wmain(int argc, wchar_t** argv) {
    try {
        require(argc == 2, "fixture directory required");
        std::wstring root = argv[1];
        auto raw = read(root + L"\\first\\manifest.txt");
        auto sig = read(root + L"\\first\\manifest.sig");
        Manifest first;
        require(verifyManifest(raw, sig, first), "CNG failed to verify Node RSA signature");
        auto modified = raw; modified[8] ^= 1;
        Manifest invalid;
        require(!verifyManifest(modified, sig, invalid), "modified manifest accepted");
        sig[0] ^= 1;
        require(!verifyManifest(raw, sig, invalid), "modified signature accepted");
        std::string text(raw.begin(), raw.end());
        for (const auto& bad : {"../escape.exe", "C:/escape.exe", "CON.exe", "a./file.exe", "a//file.exe", ".manifest"}) {
            std::string changed = text;
            auto pos = changed.find("|fayRPG.exe");
            require(pos != std::string::npos, "missing fixture exe");
            changed.replace(pos + 1, 10, bad);
            Manifest m;
            require(!parseManifest(std::vector<char>(changed.begin(), changed.end()), m), "unsafe path accepted");
        }
        std::vector<char> plain(4096, 'x'), packed, unpacked;
        require(lzmsPack(plain, packed) && lzmsUnpack(packed, unpacked, plain.size()) && unpacked == plain, "LZMS round trip");
        require(!lzmsUnpack(packed, unpacked, 4095), "unpack size limit ignored");

        g_installDir = root + L"\\install";
        SHCreateDirectoryExW(nullptr, g_installDir.c_str(), nullptr);
        g_bootPath = g_installDir + L"\\fayRPG.exe";
        require(CopyFileW((root + L"\\boot.bin").c_str(), g_bootPath.c_str(), FALSE), "boot fixture copy");
        g_baseUrl = L"https://fixture.test/";
        fixtureDir = root + L"\\first";
        workerImpl();
        std::string firstId = shaOf(raw);
        require(currentId() == firstId && verifyRelease(g_appDir, first), "initial activation failed");
        std::wstring firstDir = g_appDir;

        fixtureDir = root + L"\\second";
        failFiles = true;
        workerImpl();
        require(currentId() == firstId && verifyRelease(firstDir, first), "failed download changed current release");
        failFiles = false;
        offline = true;
        workerImpl();
        require(currentId() == firstId && verifyRelease(firstDir, first), "offline verified release failed");
        require(writeFile(firstDir + L"\\fayRPG.exe", std::vector<char>(8, 'z')), "tamper fixture");
        g_failText.clear();
        workerImpl();
        require(g_failText.find(L"Nincs elérhető") != std::wstring::npos, "offline tampered release accepted");
        offline = false;
        workerImpl();
        auto secondRaw = read(root + L"\\second\\manifest.txt");
        require(currentId() == shaOf(secondRaw), "second release activation failed");
        std::string secondId = currentId();
        fixtureDir = root + L"\\first";
        workerImpl();
        require(currentId() == secondId, "rollback changed current release");
        // A newer bootstrapper must READ a valid old manifest to upgrade it, while
        // refusing to launch that old release offline below its built-in minimum.
        g_installDir = root + L"\\install-legacy";
        SHCreateDirectoryExW(nullptr, g_installDir.c_str(), nullptr);
        g_bootPath = g_installDir + L"\\fayRPG.exe";
        require(CopyFileW((root + L"\\boot.bin").c_str(), g_bootPath.c_str(), FALSE), "legacy boot copy");
        auto olderRaw = read(root + L"\\older\\manifest.txt"), olderSig = read(root + L"\\older\\manifest.sig");
        std::string olderId = shaOf(olderRaw);
        std::wstring olderDir = g_installDir + L"\\releases\\" + widen(olderId);
        require(writeFile(olderDir + L"\\.manifest", olderRaw) && writeFile(olderDir + L"\\.sig", olderSig)
            && writeFile(olderDir + L"\\fayRPG.exe", std::vector<char>{'v','e','r','s','i','o','n','0'})
            && writeFile(g_installDir + L"\\current.txt", std::vector<char>(olderId.begin(), olderId.end())), "legacy fixture preparation");
        offline = true; g_failText.clear();
        workerImpl();
        require(g_failText.find(L"Nincs elérhető") != std::wstring::npos && currentId() == olderId, "below-minimum release launched offline");
        offline = false; fixtureDir = root + L"\\first";
        workerImpl();
        require(currentId() == firstId, "valid older installation could not upgrade across the new minimum");
        std::cout << "Native signature, path, decompression, transaction, offline integrity and rollback checks passed\n";
        return 0;
    } catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
}

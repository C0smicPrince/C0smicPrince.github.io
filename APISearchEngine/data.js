const SNIPPETS = [
  // ---------------- PROCESS ----------------
  {
    id: "proc-createprocess",
    title: "CreateProcess",
    category: "process",
    lang: "cpp",
    tags: ["spawn", "process", "win32", "exec"],
    def: "Win32 API call that creates a new process and its primary thread. The new process runs the specified executable in its own address space. Returns handles to the process and thread via a PROCESS_INFORMATION struct.",
    code:
`#include <windows.h>
#include <iostream>

int main() {
    char cmdLine[] = "notepad.exe";
    STARTUPINFOA si{};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};

    if (!CreateProcessA(nullptr, cmdLine, nullptr, nullptr, FALSE, 0,
                        nullptr, nullptr, &si, &pi)) {
        std::cerr << "CreateProcessA failed: " << GetLastError() << '\\n';
        return 1;
    }

    WaitForSingleObject(pi.hProcess, INFINITE);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return 0;
}`
  },
  {
    id: "proc-createprocessasuser",
    title: "CreateProcessAsUser",
    category: "process",
    lang: "cpp",
    tags: ["spawn", "process", "win32", "token", "impersonation"],
    def: "Spawns a process using a specified access token rather than the token of the calling process. Commonly used to launch a process in a different user context once a token has been obtained (e.g. via LogonUser or token duplication).",
    code:
`#include <windows.h>
#include <iostream>

// hToken must be a valid primary token with the required access rights.
bool launchAsUser(HANDLE hToken) {
    if (hToken == nullptr || hToken == INVALID_HANDLE_VALUE)
        return false;

    char cmdLine[] = "notepad.exe";
    STARTUPINFOA si{};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};

    if (!CreateProcessAsUserA(hToken, nullptr, cmdLine, nullptr, nullptr,
                              FALSE, 0, nullptr, nullptr, &si, &pi)) {
        std::cerr << "CreateProcessAsUserA failed: "
                  << GetLastError() << '\\n';
        return false;
    }

    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return true;
}`
  },
  {
    id: "proc-popen",
    title: "popen (capture command output)",
    category: "process",
    lang: "cpp",
    tags: ["spawn", "process", "exec", "pipe"],
    def: "The quickest way to run a command and capture its output: _popen (POSIX popen on non-Windows) runs the command through the shell and hands back a FILE* you read like any other stream. Less control than CreateProcess with redirected pipes, but far less code for simple cases.",
    code:
`#include <cstdio>
#include <array>
#include <string>
#include <iostream>

std::string runCommand(const char* command) {
    if (command == nullptr) return {};

    std::array<char, 256> buffer{};
    std::string output;
    FILE* pipe = _popen(command, "r");
    if (pipe == nullptr) return {};

    while (std::fgets(buffer.data(), static_cast<int>(buffer.size()), pipe))
        output += buffer.data();

    const int exitCode = _pclose(pipe);
    if (exitCode == -1)
        std::cerr << "_pclose failed\\n";

    return output;
}

int main() {
    std::cout << runCommand("whoami");
}`
  },
  {
    id: "proc-createprocess-capture",
    title: "CreateProcess + redirected pipes (capture output)",
    category: "process",
    lang: "cpp",
    tags: ["spawn", "process", "win32", "pipe"],
    def: "The explicit Win32 way to capture a child process's output: create an anonymous pipe, mark the read end non-inheritable, point the child's STARTUPINFO at the write end, then read from the pipe after launching. More code than popen, but full control over handle inheritance, buffering and timing.",
    code:
`#include <windows.h>
#include <string>
#include <iostream>

std::string runAndCapture() {
    SECURITY_ATTRIBUTES sa{};
    sa.nLength = sizeof(sa);
    sa.bInheritHandle = TRUE;

    HANDLE hRead = nullptr, hWrite = nullptr;
    if (!CreatePipe(&hRead, &hWrite, &sa, 0)) {
        std::cerr << "CreatePipe failed: " << GetLastError() << '\\n';
        return {};
    }
    if (!SetHandleInformation(hRead, HANDLE_FLAG_INHERIT, 0)) {
        std::cerr << "SetHandleInformation failed: " << GetLastError() << '\\n';
        CloseHandle(hRead);
        CloseHandle(hWrite);
        return {};
    }

    STARTUPINFOA si{};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES;
    si.hStdOutput = hWrite;
    si.hStdError = hWrite;
    si.hStdInput = GetStdHandle(STD_INPUT_HANDLE);

    PROCESS_INFORMATION pi{};
    char cmdLine[] = "cmd.exe /c whoami";
    BOOL created = CreateProcessA(nullptr, cmdLine, nullptr, nullptr, TRUE,
                                  CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
    CloseHandle(hWrite); // Parent must close its write end so EOF is observable.
    if (!created) {
        std::cerr << "CreateProcessA failed: " << GetLastError() << '\\n';
        CloseHandle(hRead);
        return {};
    }

    std::string output;
    char buffer[4096];
    for (;;) {
        DWORD bytesRead = 0;
        if (!ReadFile(hRead, buffer, sizeof(buffer), &bytesRead, nullptr)) {
            DWORD error = GetLastError();
            if (error != ERROR_BROKEN_PIPE)
                std::cerr << "ReadFile failed: " << error << '\\n';
            break;
        }
        if (bytesRead == 0) break;
        output.append(buffer, bytesRead);
    }

    WaitForSingleObject(pi.hProcess, INFINITE);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    CloseHandle(hRead);
    return output;
}

int main() {
    std::cout << runAndCapture();
}`
  },
  {
    id: "proc-fork-exec",
    title: "fork + execve",
    category: "process",
    lang: "cpp",
    tags: ["spawn", "process", "linux", "posix"],
    def: "The classic POSIX pattern: fork() duplicates the calling process, and the child replaces its image with a new program via execve(). This is how shells and most Unix process launchers work under the hood.",
    code:
`#include <unistd.h>
#include <sys/wait.h>
#include <cerrno>
#include <cstdio>

extern char** environ;

int main() {
    pid_t pid = fork();
    if (pid == -1) {
        perror("fork");
        return 1;
    }

    if (pid == 0) {
        char* const argv[] = {
            const_cast<char*>("/bin/ls"),
            const_cast<char*>("-la"),
            nullptr
        };
        execve("/bin/ls", argv, environ);
        perror("execve");
        _exit(127);
    }

    int status = 0;
    while (waitpid(pid, &status, 0) == -1) {
        if (errno == EINTR) continue;
        perror("waitpid");
        return 1;
    }

    return WIFEXITED(status) ? WEXITSTATUS(status) : 1;
}`
  },

  // ---------------- MEMORY ----------------
  {
    id: "mem-virtualalloc",
    title: "VirtualAlloc",
    category: "memory",
    lang: "cpp",
    tags: ["memory", "allocate", "win32"],
    def: "Reserves and/or commits a region of pages in the calling process's own virtual address space. The region can be given RWX protection flags at allocation time or changed later with VirtualProtect.",
    code:
`#include <windows.h>
#include <iostream>

int main() {
    constexpr SIZE_T size = 0x1000;
    void* mem = VirtualAlloc(nullptr, size, MEM_RESERVE | MEM_COMMIT,
                             PAGE_READWRITE);
    if (mem == nullptr) {
        std::cerr << "VirtualAlloc failed: " << GetLastError() << '\\n';
        return 1;
    }

    // Use the allocated region here.

    if (!VirtualFree(mem, 0, MEM_RELEASE)) {
        std::cerr << "VirtualFree failed: " << GetLastError() << '\\n';
        return 1;
    }
    return 0;
}`
  },
  {
    id: "mem-virtualallocex",
    title: "VirtualAllocEx + WriteProcessMemory",
    category: "memory",
    lang: "cpp",
    tags: ["memory", "allocate", "remote", "win32"],
    def: "VirtualAllocEx allocates memory inside the address space of a different (remote) process, given a handle to it. WriteProcessMemory then copies data into that remote region. Together they are the standard primitive for placing data or code into another process.",
    code:
`#include <windows.h>
#include <iostream>

// Writes data into a process you own or are authorized to inspect.
// pid, buffer and bufSize must describe valid input data.
bool writeBufferToProcess(DWORD pid, const void* buffer, SIZE_T bufSize) {
    if (pid == 0 || buffer == nullptr || bufSize == 0) return false;

    HANDLE process = OpenProcess(PROCESS_VM_OPERATION | PROCESS_VM_WRITE,
                                 FALSE, pid);
    if (process == nullptr) {
        std::cerr << "OpenProcess failed: " << GetLastError() << '\\n';
        return false;
    }

    void* remoteMem = VirtualAllocEx(process, nullptr, bufSize,
                                     MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
    if (remoteMem == nullptr) {
        std::cerr << "VirtualAllocEx failed: " << GetLastError() << '\\n';
        CloseHandle(process);
        return false;
    }

    SIZE_T written = 0;
    BOOL ok = WriteProcessMemory(process, remoteMem, buffer, bufSize, &written);
    bool success = ok && written == bufSize;

    if (!success) {
        std::cerr << "WriteProcessMemory failed/incomplete: "
                  << GetLastError() << '\\n';
        VirtualFreeEx(process, remoteMem, 0, MEM_RELEASE);
    }
    // On success, remoteMem remains allocated; release it in the target
    // through an appropriate authorized cleanup mechanism.
    CloseHandle(process);
    return success;
}`
  },
  {
    id: "mem-heapalloc",
    title: "HeapAlloc",
    category: "memory",
    lang: "cpp",
    tags: ["memory", "allocate", "win32", "heap"],
    def: "Allocates a block of memory from a specified heap (commonly the process default heap from GetProcessHeap). Lower-level than malloc/new, which are typically implemented on top of the CRT's own heap.",
    code:
`#include <windows.h>
#include <iostream>

int main() {
    HANDLE heap = GetProcessHeap();
    if (heap == nullptr) {
        std::cerr << "GetProcessHeap failed: " << GetLastError() << '\\n';
        return 1;
    }

    void* mem = HeapAlloc(heap, HEAP_ZERO_MEMORY, 256);
    if (mem == nullptr) {
        std::cerr << "HeapAlloc failed\\n";
        return 1;
    }

    // Use memory here.

    if (!HeapFree(heap, 0, mem)) {
        std::cerr << "HeapFree failed: " << GetLastError() << '\\n';
        return 1;
    }
    return 0;
}`
  },
  {
    id: "mem-new-delete",
    title: "new / delete / std::vector",
    category: "memory",
    lang: "cpp",
    tags: ["memory", "allocate", "raii", "smart-pointers"],
    def: "C++'s native memory management: new/delete allocate and construct a single object (and must be paired, like malloc/free). For a dynamically-sized buffer, std::vector is almost always the better choice over a raw new[]/malloc call, since it manages its own memory and cleans up automatically.",
    code:
`#include <memory>
#include <vector>

int main() {
    auto value = std::make_unique<int>(42);
    std::vector<char> buffer(256, 0);

    // Use value and buffer; both release their storage automatically.
    return 0;
}`
  },
  {
    id: "mem-virtualprotect",
    title: "VirtualProtect",
    category: "memory",
    lang: "cpp",
    tags: ["memory", "permissions", "win32"],
    def: "Changes the protection flags (e.g. read/write/execute) on an existing committed region of pages in the calling process. Often used to flip a buffer from writable to executable after writing data into it.",
    code:
`#include <windows.h>
#include <iostream>

bool makeRegionReadExecute(void* address, SIZE_T size) {
    if (address == nullptr || size == 0) return false;

    DWORD oldProtect = 0;
    if (!VirtualProtect(address, size, PAGE_EXECUTE_READ, &oldProtect)) {
        std::cerr << "VirtualProtect failed: " << GetLastError() << '\\n';
        return false;
    }

    // Restore oldProtect with VirtualProtect when the change is no longer needed.
    return true;
}`
  },

  // ---------------- THREADING ----------------
  {
    id: "thread-createthread",
    title: "CreateThread",
    category: "threading",
    lang: "cpp",
    tags: ["thread", "win32"],
    def: "Creates a new thread running inside the calling process, starting at a given function pointer. The thread runs concurrently and shares the process's address space.",
    code:
`#include <windows.h>
#include <iostream>

DWORD WINAPI ThreadProc(LPVOID parameter) {
    int* value = static_cast<int*>(parameter);
    if (value != nullptr)
        std::cout << "Worker value: " << *value << '\\n';
    return 0;
}

int main() {
    int value = 42;
    HANDLE thread = CreateThread(nullptr, 0, ThreadProc, &value, 0, nullptr);
    if (thread == nullptr) {
        std::cerr << "CreateThread failed: " << GetLastError() << '\\n';
        return 1;
    }

    WaitForSingleObject(thread, INFINITE);
    CloseHandle(thread);
    return 0;
}`
  },
  {
    id: "thread-createremotethread",
    title: "CreateRemoteThread",
    category: "threading",
    lang: "cpp",
    tags: ["thread", "remote", "win32", "injection"],
    def: "Creates a thread that runs in the address space of a different (remote) process. The start address must point to code already mapped into that process, which is why it is typically paired with VirtualAllocEx/WriteProcessMemory.",
    code:
`#include <windows.h>

// CreateRemoteThread requires a valid process handle and a start routine
// that is already valid in the target process's address space. A function
// pointer in the caller is not generally a valid remote start address.
// Use documented debugging/instrumentation facilities for authorized
// diagnostics rather than assuming a local function pointer can be reused.`
  },
  {
    id: "thread-cpp-std",
    title: "std::thread",
    category: "threading",
    lang: "cpp",
    tags: ["thread", "c++", "concurrency"],
    def: "C++11's standard library thread abstraction, wrapping the native OS thread API on whichever platform you compile for.",
    code:
`#include <thread>
#include <iostream>

void worker(int id) {
    std::cout << "thread " << id << " running\\n";
}

int main() {
    std::thread thread(worker, 1);
    if (thread.joinable())
        thread.join();
    return 0;
}`
  },
  {
    id: "thread-jthread",
    title: "std::jthread (auto-joining, C++20)",
    category: "threading",
    lang: "cpp",
    tags: ["thread", "concurrency", "c++20"],
    def: "C++20's std::jthread improves on std::thread by automatically joining in its destructor - no need to remember .join() on every exit path - and by supporting cooperative cancellation through a built-in std::stop_token.",
    code:
`#include <thread>
#include <iostream>
#include <stop_token>

void worker(std::stop_token stopToken, int id) {
    while (!stopToken.stop_requested()) {
        std::cout << "thread " << id << " running\\n";
        break; // Demonstration: one iteration.
    }
}

int main() {
    std::jthread thread(worker, 1); // C++20; joins automatically.
    return 0;
}`
  },

  // ---------------- NETWORKING ----------------
  {
    id: "net-posix-socket",
    title: "POSIX socket (getaddrinfo + connect)",
    category: "network",
    lang: "cpp",
    tags: ["network", "socket", "tcp", "posix"],
    def: "Cross-platform (POSIX) TCP client: resolve a hostname with getaddrinfo, connect to the first usable address, then send/recv. Portable to Linux and macOS without pulling in Winsock.",
    code:
`#include <sys/types.h>
#include <sys/socket.h>
#include <netdb.h>
#include <unistd.h>
#include <cerrno>
#include <cstring>
#include <iostream>
#include <string>

int main() {
    addrinfo hints{};
    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;

    addrinfo* results = nullptr;
    int rc = getaddrinfo("example.com", "80", &hints, &results);
    if (rc != 0) {
        std::cerr << "getaddrinfo: " << gai_strerror(rc) << '\\n';
        return 1;
    }

    int sock = -1;
    for (addrinfo* p = results; p != nullptr; p = p->ai_next) {
        sock = socket(p->ai_family, p->ai_socktype, p->ai_protocol);
        if (sock == -1) continue;
        if (connect(sock, p->ai_addr, p->ai_addrlen) == 0) break;
        close(sock);
        sock = -1;
    }
    freeaddrinfo(results);

    if (sock == -1) {
        std::cerr << "Could not connect\\n";
        return 1;
    }

    const std::string request =
        "GET / HTTP/1.1\\r\\nHost: example.com\\r\\nConnection: close\\r\\n\\r\\n";
    std::size_t sent = 0;
    while (sent < request.size()) {
        ssize_t n = send(sock, request.data() + sent, request.size() - sent, 0);
        if (n < 0) {
            if (errno == EINTR) continue;
            std::cerr << "send: " << std::strerror(errno) << '\\n';
            close(sock);
            return 1;
        }
        if (n == 0) break;
        sent += static_cast<std::size_t>(n);
    }

    char buffer[4096];
    for (;;) {
        ssize_t n = recv(sock, buffer, sizeof(buffer), 0);
        if (n == 0) break;
        if (n < 0) {
            if (errno == EINTR) continue;
            std::cerr << "recv: " << std::strerror(errno) << '\\n';
            close(sock);
            return 1;
        }
        std::cout.write(buffer, n);
    }
    close(sock);
    return 0;
}`
  },
  {
    id: "net-winsock",
    title: "Winsock2 TCP client",
    category: "network",
    lang: "cpp",
    tags: ["network", "socket", "tcp", "win32"],
    def: "Raw Winsock2 TCP client: initialize the library, create a socket, resolve the target and connect. Requires linking against ws2_32.lib.",
    code:
`#include <winsock2.h>
#include <ws2tcpip.h>
#include <iostream>
#include <string>
#pragma comment(lib, "ws2_32.lib")

int main() {
    WSADATA wsa{};
    int rc = WSAStartup(MAKEWORD(2, 2), &wsa);
    if (rc != 0) {
        std::cerr << "WSAStartup failed: " << rc << '\\n';
        return 1;
    }

    addrinfo hints{};
    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;
    addrinfo* results = nullptr;

    rc = getaddrinfo("example.com", "80", &hints, &results);
    if (rc != 0) {
        std::cerr << "getaddrinfo failed: " << rc << '\\n';
        WSACleanup();
        return 1;
    }

    SOCKET s = INVALID_SOCKET;
    for (addrinfo* p = results; p != nullptr; p = p->ai_next) {
        s = socket(p->ai_family, p->ai_socktype, p->ai_protocol);
        if (s == INVALID_SOCKET) continue;
        if (connect(s, p->ai_addr, static_cast<int>(p->ai_addrlen)) == 0)
            break;
        closesocket(s);
        s = INVALID_SOCKET;
    }
    freeaddrinfo(results);

    if (s == INVALID_SOCKET) {
        std::cerr << "connect failed: " << WSAGetLastError() << '\\n';
        WSACleanup();
        return 1;
    }

    const std::string request =
        "GET / HTTP/1.1\\r\\nHost: example.com\\r\\nConnection: close\\r\\n\\r\\n";
    std::size_t sent = 0;
    while (sent < request.size()) {
        int n = send(s, request.data() + sent,
                     static_cast<int>(request.size() - sent), 0);
        if (n == SOCKET_ERROR) {
            std::cerr << "send failed: " << WSAGetLastError() << '\\n';
            closesocket(s);
            WSACleanup();
            return 1;
        }
        if (n == 0) break;
        sent += static_cast<std::size_t>(n);
    }

    char buffer[4096];
    for (;;) {
        int n = recv(s, buffer, sizeof(buffer), 0);
        if (n == 0) break;
        if (n == SOCKET_ERROR) {
            std::cerr << "recv failed: " << WSAGetLastError() << '\\n';
            closesocket(s);
            WSACleanup();
            return 1;
        }
        std::cout.write(buffer, n);
    }

    closesocket(s);
    WSACleanup();
    return 0;
}`
  },
  {
    id: "net-winhttp",
    title: "WinHTTP GET request",
    category: "network",
    lang: "cpp",
    tags: ["network", "http", "win32", "winhttp"],
    def: "Windows' built-in high-level HTTP client API. Handles the connection, TLS and HTTP protocol framing for you, in contrast to building raw HTTP over a Winsock TCP socket. Requires linking against winhttp.lib.",
    code:
`#include <windows.h>
#include <winhttp.h>
#include <string>
#include <iostream>
#pragma comment(lib, "winhttp.lib")

bool httpGet(const wchar_t* host, const wchar_t* path, std::string& body) {
    body.clear();
    if (host == nullptr || path == nullptr) return false;

    HINTERNET session = WinHttpOpen(
        L"snippet_vault/1.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
        WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (!session) {
        std::cerr << "WinHttpOpen failed: " << GetLastError() << '\\n';
        return false;
    }
    WinHttpSetTimeouts(session, 5000, 5000, 10000, 10000);

    HINTERNET connection = WinHttpConnect(
        session, host, INTERNET_DEFAULT_HTTPS_PORT, 0);
    if (!connection) {
        std::cerr << "WinHttpConnect failed: " << GetLastError() << '\\n';
        WinHttpCloseHandle(session);
        return false;
    }

    HINTERNET request = WinHttpOpenRequest(
        connection, L"GET", path, nullptr, WINHTTP_NO_REFERER,
        WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE);
    if (!request) {
        std::cerr << "WinHttpOpenRequest failed: " << GetLastError() << '\\n';
        WinHttpCloseHandle(connection);
        WinHttpCloseHandle(session);
        return false;
    }

    bool success = false;
    if (!WinHttpSendRequest(request, WINHTTP_NO_ADDITIONAL_HEADERS, 0,
                            WINHTTP_NO_REQUEST_DATA, 0, 0, 0)) {
        std::cerr << "WinHttpSendRequest failed: " << GetLastError() << '\\n';
        goto cleanup;
    }
    if (!WinHttpReceiveResponse(request, nullptr)) {
        std::cerr << "WinHttpReceiveResponse failed: " << GetLastError() << '\\n';
        goto cleanup;
    }

    {
        DWORD status = 0, statusSize = sizeof(status);
        if (!WinHttpQueryHeaders(request,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                WINHTTP_HEADER_NAME_BY_INDEX, &status, &statusSize,
                WINHTTP_NO_HEADER_INDEX)) {
            std::cerr << "WinHttpQueryHeaders failed: " << GetLastError() << '\\n';
            goto cleanup;
        }
        if (status < 200 || status >= 300) {
            std::cerr << "HTTP status: " << status << '\\n';
            goto cleanup;
        }
    }

    for (;;) {
        DWORD available = 0;
        if (!WinHttpQueryDataAvailable(request, &available)) {
            std::cerr << "WinHttpQueryDataAvailable failed: "
                      << GetLastError() << '\\n';
            goto cleanup;
        }
        if (available == 0) break;

        std::string chunk(available, '\\0');
        DWORD bytesRead = 0;
        if (!WinHttpReadData(request, chunk.data(), available, &bytesRead)) {
            std::cerr << "WinHttpReadData failed: " << GetLastError() << '\\n';
            goto cleanup;
        }
        if (bytesRead == 0) break;
        body.append(chunk.data(), bytesRead);
    }
    success = true;

cleanup:
    WinHttpCloseHandle(request);
    WinHttpCloseHandle(connection);
    WinHttpCloseHandle(session);
    return success;
}

int main() {
    std::string body;
    if (!httpGet(L"example.com", L"/", body)) return 1;
    std::cout << body;
    return 0;
}`
  },

  // ---------------- FILE I/O ----------------
  {
    id: "file-readwritefile",
    title: "ReadFile / WriteFile",
    category: "fileio",
    lang: "cpp",
    tags: ["file", "io", "win32"],
    def: "Low-level Win32 file I/O. CreateFile opens or creates a file handle; ReadFile/WriteFile operate on it directly, bypassing the CRT's buffered stdio layer.",
    code:
`#include <windows.h>
#include <iostream>

int main() {
    HANDLE file = CreateFileA("out.txt", GENERIC_WRITE, 0, nullptr,
                              CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) {
        std::cerr << "CreateFileA failed: " << GetLastError() << '\\n';
        return 1;
    }

    constexpr char message[] = "hello\\n";
    DWORD written = 0;
    BOOL ok = WriteFile(file, message,
                        static_cast<DWORD>(sizeof(message) - 1),
                        &written, nullptr);
    DWORD error = ok ? ERROR_SUCCESS : GetLastError();
    CloseHandle(file);

    if (!ok || written != sizeof(message) - 1) {
        std::cerr << "WriteFile failed/incomplete: " << error << '\\n';
        return 1;
    }
    return 0;
}`
  },
  {
    id: "file-fstream",
    title: "std::ofstream / std::ifstream",
    category: "fileio",
    lang: "cpp",
    tags: ["file", "io", "raii"],
    def: "C++'s standard file stream classes. Each stream's destructor closes the underlying file automatically when it goes out of scope (RAII) - no explicit close() call needed on the normal path.",
    code:
`#include <fstream>
#include <iostream>
#include <string>

int main() {
    {
        std::ofstream out("out.txt", std::ios::binary);
        if (!out) {
            std::cerr << "Could not open file for writing\\n";
            return 1;
        }
        out << "hello\\n";
        if (!out) {
            std::cerr << "Write failed\\n";
            return 1;
        }
    }

    std::ifstream in("out.txt");
    if (!in) {
        std::cerr << "Could not open file for reading\\n";
        return 1;
    }

    std::string line;
    while (std::getline(in, line))
        std::cout << line << '\\n';

    if (in.bad()) {
        std::cerr << "Read error\\n";
        return 1;
    }
    return 0;
}`
  },

  // ---------------- CRYPTO ----------------
  {
    id: "crypto-bcrypt-hash",
    title: "BCryptHashData (SHA-256)",
    category: "crypto",
    lang: "cpp",
    tags: ["crypto", "hash", "win32", "cng"],
    def: "Computes a cryptographic hash using Windows CNG (Cryptography API: Next Generation), the modern replacement for the legacy CryptoAPI. Requires opening an algorithm provider and a hash object before hashing data.",
    code:
`#include <windows.h>
#include <bcrypt.h>
#include <array>
#include <cstdio>
#pragma comment(lib, "bcrypt.lib")

bool sha256(const UCHAR* data, ULONG dataLen,
            std::array<UCHAR, 32>& digest) {
    if (data == nullptr && dataLen != 0) return false;

    BCRYPT_ALG_HANDLE algorithm = nullptr;
    BCRYPT_HASH_HANDLE hashHandle = nullptr;
    NTSTATUS status = BCryptOpenAlgorithmProvider(
        &algorithm, BCRYPT_SHA256_ALGORITHM, nullptr, 0);
    if (!BCRYPT_SUCCESS(status)) return false;

    status = BCryptCreateHash(algorithm, &hashHandle,
                              nullptr, 0, nullptr, 0, 0);
    if (BCRYPT_SUCCESS(status) && dataLen != 0) {
        status = BCryptHashData(hashHandle,
                                const_cast<PUCHAR>(data), dataLen, 0);
    }
    if (BCRYPT_SUCCESS(status)) {
        status = BCryptFinishHash(hashHandle, digest.data(),
                                  static_cast<ULONG>(digest.size()), 0);
    }

    if (hashHandle) BCryptDestroyHash(hashHandle);
    BCryptCloseAlgorithmProvider(algorithm, 0);

    if (!BCRYPT_SUCCESS(status)) {
        digest.fill(0);
        return false;
    }
    return true;
}

int main() {
    constexpr UCHAR message[] = "hello world";
    std::array<UCHAR, 32> digest{};
    if (!sha256(message, static_cast<ULONG>(sizeof(message) - 1), digest))
        return 1;

    for (UCHAR byte : digest)
        std::printf("%02x", static_cast<unsigned int>(byte));
    std::printf("\\n");
}`
  },
  {
    id: "crypto-openssl-sha256",
    title: "OpenSSL EVP SHA-256",
    category: "crypto",
    lang: "cpp",
    tags: ["crypto", "hash", "openssl"],
    def: "Cross-platform hashing via OpenSSL's modern EVP interface, which works the same way across every supported algorithm - just swap EVP_sha256() for EVP_sha1(), EVP_sha3_256(), etc. The legacy SHA256_Init/Update/Final functions still exist but are deprecated in favor of EVP.",
    code:
`#include <openssl/evp.h>
#include <array>
#include <cstdio>
#include <cstring>
#include <iostream>

bool sha256(const unsigned char* data, std::size_t length,
            std::array<unsigned char, 32>& output) {
    if (data == nullptr && length != 0) return false;

    EVP_MD_CTX* context = EVP_MD_CTX_new();
    if (context == nullptr) return false;

    unsigned int outputLength = 0;
    bool ok =
        EVP_DigestInit_ex(context, EVP_sha256(), nullptr) == 1 &&
        EVP_DigestUpdate(context, data, length) == 1 &&
        EVP_DigestFinal_ex(context, output.data(), &outputLength) == 1 &&
        outputLength == output.size();

    EVP_MD_CTX_free(context);
    if (!ok) output.fill(0);
    return ok;
}

int main() {
    constexpr char message[] = "hello world";
    std::array<unsigned char, 32> digest{};
    if (!sha256(reinterpret_cast<const unsigned char*>(message),
                std::strlen(message), digest)) {
        std::cerr << "SHA-256 failed\\n";
        return 1;
    }

    for (unsigned char byte : digest)
        std::printf("%02x", static_cast<unsigned int>(byte));
    std::printf("\\n");
}`
  },

  // ---------------- PERSISTENCE ----------------
  {
    id: "persist-run-key",
    title: "Registry Run key",
    category: "persistence",
    lang: "cpp",
    tags: ["persistence", "registry", "win32"],
    def: "Writes a value under the HKCU Run key, which Windows Explorer reads and executes at user logon. One of the most commonly documented autostart locations, and one of the first places defenders and EDR check.",
    code:
`#include <windows.h>
#include <iostream>

// Demonstrates writing a per-user Run value for an application you own.
int main() {
    constexpr char subkey[] =
        "Software\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Run";
    constexpr char valueName[] = "MyApp";
    constexpr char executablePath[] = "C:\\\\Path\\\\To\\\\YourApp.exe";

    HKEY key = nullptr;
    LSTATUS status = RegOpenKeyExA(HKEY_CURRENT_USER, subkey, 0,
                                   KEY_SET_VALUE, &key);
    if (status != ERROR_SUCCESS) {
        std::cerr << "RegOpenKeyExA failed: " << status << '\\n';
        return 1;
    }

    status = RegSetValueExA(key, valueName, 0, REG_SZ,
        reinterpret_cast<const BYTE*>(executablePath),
        static_cast<DWORD>(sizeof(executablePath)));
    RegCloseKey(key);

    if (status != ERROR_SUCCESS) {
        std::cerr << "RegSetValueExA failed: " << status << '\\n';
        return 1;
    }
    return 0;
}`
  },

  // ---------------- EVASION / ANALYSIS ----------------
  {
    id: "evasion-isdebuggerpresent",
    title: "IsDebuggerPresent",
    category: "evasion",
    lang: "cpp",
    tags: ["anti-debug", "evasion", "win32"],
    def: "Checks the BeingDebugged flag in the current process's PEB to see whether a user-mode debugger is attached. Trivially bypassed, but the most commonly taught anti-debug check and a building block for more advanced ones.",
    code:
`#include <windows.h>
#include <iostream>

int main() {
    if (IsDebuggerPresent())
        std::cout << "A debugger is attached according to this check.\\n";
    else
        std::cout << "No debugger detected by this check.\\n";
    return 0;
}`
  },
  {
    id: "evasion-dynamic-resolve",
    title: "LoadLibrary + GetProcAddress",
    category: "evasion",
    lang: "cpp",
    tags: ["evasion", "dynamic-resolution", "win32"],
    def: "Resolves a function address at runtime instead of statically importing it, so the function name does not appear in the binary's import address table. A foundational technique for API resolution / IAT obfuscation.",
    code:
`#include <windows.h>
#include <iostream>

using GetTickCount64Fn = ULONGLONG (WINAPI*)();

int main() {
    HMODULE module = LoadLibraryA("kernel32.dll");
    if (module == nullptr) {
        std::cerr << "LoadLibraryA failed: " << GetLastError() << '\\n';
        return 1;
    }

    auto getTickCount64 = reinterpret_cast<GetTickCount64Fn>(
        GetProcAddress(module, "GetTickCount64"));
    if (getTickCount64 == nullptr) {
        std::cerr << "GetProcAddress failed: " << GetLastError() << '\\n';
        FreeLibrary(module);
        return 1;
    }

    std::cout << "Uptime (ms): " << getTickCount64() << '\\n';
    FreeLibrary(module);
    return 0;
}`
  },
];

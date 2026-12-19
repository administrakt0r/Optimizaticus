#include <windows.h>
#include <stdio.h>
#include <wchar.h>

static int file_exists(const wchar_t *path) {
    DWORD attr = GetFileAttributesW(path);
    return (attr != INVALID_FILE_ATTRIBUTES && !(attr & FILE_ATTRIBUTE_DIRECTORY));
}

static int run_process_and_wait(const wchar_t *exe, wchar_t *cmdline, const wchar_t *cwd) {
    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    ZeroMemory(&pi, sizeof(pi));
    si.cb = sizeof(si);
    if (!CreateProcessW(exe, cmdline, NULL, NULL, FALSE, 0, NULL, cwd, &si, &pi)) {
        return -1;
    }
    WaitForSingleObject(pi.hProcess, INFINITE);
    DWORD code = 1;
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);
    return (int)code;
}

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE hPrev, PWSTR pCmdLine, int nCmdShow) {
    (void)hInst; (void)hPrev; (void)pCmdLine; (void)nCmdShow;

    wchar_t exePath[MAX_PATH];
    GetModuleFileNameW(NULL, exePath, MAX_PATH);
    wchar_t *lastSlash = wcsrchr(exePath, L'\\');
    if (lastSlash) *lastSlash = L'\0';

    wchar_t appDir[MAX_PATH];
    swprintf(appDir, MAX_PATH, L"%ls\\app", exePath);

    wchar_t portableExe[MAX_PATH];
    swprintf(portableExe, MAX_PATH, L"%ls\\dist-win\\Optimizaticus.exe", appDir);

    if (file_exists(portableExe)) {
        STARTUPINFOW si;
        PROCESS_INFORMATION pi;
        ZeroMemory(&si, sizeof(si));
        ZeroMemory(&pi, sizeof(pi));
        si.cb = sizeof(si);
        if (CreateProcessW(portableExe, NULL, NULL, NULL, FALSE, 0, NULL, appDir, &si, &pi)) {
            CloseHandle(pi.hProcess);
            CloseHandle(pi.hThread);
            return 0;
        }
    }

    wchar_t electronExe[MAX_PATH];
    wchar_t mainJs[MAX_PATH];
    swprintf(electronExe, MAX_PATH, L"%ls\\node_modules\\electron\\dist\\electron.exe", appDir);
    swprintf(mainJs, MAX_PATH, L"%ls\\dist-electron\\electron\\main.js", appDir);

    // Zero-friction first-run bootstrap if node_modules/dist are not yet built on Windows
    if (!file_exists(electronExe) || !file_exists(mainJs)) {
        wchar_t cmd[2048];
        swprintf(cmd, 2048,
            L"powershell.exe -NoProfile -ExecutionPolicy Bypass -Command \"Set-Location '%ls'; npm install --no-audit --no-fund; npm run build\"",
            appDir);
        int rc = run_process_and_wait(NULL, cmd, appDir);
        if (rc != 0 || !file_exists(electronExe)) {
            MessageBoxW(
                NULL,
                L"Optimizaticus could not find Node.js/npm or failed to bootstrap dependencies.\n\nPlease install Node.js LTS (https://nodejs.org) or run the pre-packaged Optimizaticus-Setup.exe.",
                L"Optimizaticus Launcher",
                MB_OK | MB_ICONERROR
            );
            return 1;
        }
    }

    wchar_t launchCmd[2048];
    swprintf(launchCmd, 2048, L"\"%ls\" \"%ls\"", electronExe, mainJs);

    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    ZeroMemory(&pi, sizeof(pi));
    si.cb = sizeof(si);
    if (!CreateProcessW(electronExe, launchCmd, NULL, NULL, FALSE, 0, NULL, appDir, &si, &pi)) {
        MessageBoxW(NULL, L"Failed to start Optimizaticus.", L"Optimizaticus Launcher", MB_OK | MB_ICONERROR);
        return 1;
    }
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);
    return 0;
}

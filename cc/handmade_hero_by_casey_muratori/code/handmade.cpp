#include <stdio.h>
#include <windows.h>
#include <stdint.h>
#include <xinput.h>
#include <dsound.h>

#define internal static
#define local_persist static
#define g_var static

typedef int32_t bool32;

struct win32_bitmap_buffer {
    BITMAPINFO Info;
    void *Memory;
    int Width;
    int Height;
    int BytePerPixel;
};

// TODO: Temporary Global varible
g_var bool G_Running = true;
g_var win32_bitmap_buffer G_BackBuffer;
g_var LPDIRECTSOUNDBUFFER G_SecondaryBuffer;

struct win32_window_dimension {
    int Width;
    int Height;
};

#define X_Input_Get_State(name) DWORD WINAPI name(DWORD dwUserIndex, \
                                                  XINPUT_STATE* pState)
typedef X_Input_Get_State(x_input_get_state);
X_Input_Get_State(XInputGetStateStub) { return ERROR_DEVICE_NOT_CONNECTED; }
g_var x_input_get_state *XInputGetState_ = XInputGetStateStub;
#define XInputGetState XInputGetState_

#define X_Input_Set_State(name) DWORD WINAPI name(DWORD dwUserIndex, \
                                                  XINPUT_VIBRATION* pVibration)
typedef X_Input_Set_State(x_input_set_state);
X_Input_Set_State(XInputSetStateStub) { return ERROR_DEVICE_NOT_CONNECTED; }
g_var x_input_set_state *XInputSetState_ = XInputSetStateStub;
#define XInputSetState XInputSetState_

#define Direct_Sound_Create(name) HRESULT WINAPI name(LPCGUID lpGUID,      \
                                                      LPDIRECTSOUND *ppDS, \
                                                      LPUNKNOWN pUnkOuter);
typedef Direct_Sound_Create(direct_sound_create);
// Direct_Sound_Create(DiresctSoundCreateStub) { return 0; }
// g_var direct_sound_create *DiresctSoundCreate_ = DiresctSoundCreateStub;
// #define DiresctSoundCreate DiresctSoundCreate_ 

internal void Win32LoadInput(void) {
    HMODULE XInputLibrary = LoadLibraryA("xinput1_4.dll");
    if (!XInputLibrary) {
        // TODO: Diagnostic
        XInputLibrary = LoadLibraryA("xinput1_3.dll");
    }
    if (XInputLibrary) {
        XInputGetState = (x_input_get_state *)GetProcAddress(XInputLibrary, "XInputGetState");
        XInputSetState = (x_input_set_state *)GetProcAddress(XInputLibrary, "XInputSetState");
    } else {
        // TODO: Diagnostic
    }
}

internal win32_window_dimension Win32GetWindowDimension(HWND window) {
    win32_window_dimension Result;
    RECT ClientRect;
    GetClientRect(window, &ClientRect);
    Result.Width  = ClientRect.right - ClientRect.left;
    Result.Height = ClientRect.bottom - ClientRect.top;

    return Result;
}

internal void Win32InitDSound(HWND window,
                              int32_t sample_per_sec,
                              int32_t buffer_size)
{
    // NOTE: Load the library
    HMODULE DSoundLibrary = LoadLibraryA("dsound.dll");
    if (DSoundLibrary) {
        // NOTE: Get a DirectSound Object
        direct_sound_create *DirectSoundCreate = (direct_sound_create *)GetProcAddress(DSoundLibrary, "DirectSoundCreate");
        LPDIRECTSOUND DirectSound;

        WAVEFORMATEX WaveFmt = {};
        WaveFmt.wFormatTag      = WAVE_FORMAT_PCM;
        WaveFmt.nChannels       = 2;
        WaveFmt.nSamplesPerSec  = sample_per_sec;
        WaveFmt.wBitsPerSample  = 16;
        WaveFmt.nBlockAlign     = (WaveFmt.nChannels*WaveFmt.wBitsPerSample)/8;
        WaveFmt.nAvgBytesPerSec = WaveFmt.nSamplesPerSec*WaveFmt.nBlockAlign;
        WaveFmt.cbSize          = 0;

        if (DirectSoundCreate && SUCCEEDED(DirectSoundCreate(0, &DirectSound, 0))) {
            // NOTE: "Create" a primary buffer
            if (SUCCEEDED(DirectSound->SetCooperativeLevel(window, DSSCL_PRIORITY))) {
                DSBUFFERDESC BufferDesc = {};
                BufferDesc.dwSize  = sizeof(BufferDesc); 
                BufferDesc.dwFlags = DSBCAPS_PRIMARYBUFFER;
                LPDIRECTSOUNDBUFFER PrimaryBuffer;

                if (SUCCEEDED(DirectSound->CreateSoundBuffer(&BufferDesc, &PrimaryBuffer, 0))) {
                    if (SUCCEEDED(PrimaryBuffer->SetFormat(&WaveFmt))) {

                    } else {
                        // TODO: Diagnostic
                    }
                } else {
                    // TODO: Diagnostic
                }
            } else {
                // TODO: Diagnostic
            }
        } else {
            // TODO: Diagnostic
        }
        DSBUFFERDESC BufferDesc = {};
        BufferDesc.dwSize        = sizeof(BufferDesc); 
        BufferDesc.dwFlags       = 0;
        BufferDesc.dwBufferBytes = buffer_size;
        BufferDesc.lpwfxFormat   = &WaveFmt;
        if (SUCCEEDED(DirectSound->CreateSoundBuffer(&BufferDesc, &G_SecondaryBuffer, 0))) {
            // NOTE: "Create" a seconed buffer
        }
        // NOTE: Start playing
    } else {
        // TODO: Diagnostic
    }
}

/* DIB Device Independent Bitmap is window GDI display that can be write in to
 * using bitmap */
internal void RenderRectGradientBG(win32_bitmap_buffer *buffer,
                                   int red_offset,
                                   int green_offset,
                                   int blue_offset)
{
    // int Width = BitmapWidth;
    // int Height = BitmapHeight;
    int Pitch = buffer->Width*buffer->BytePerPixel;
    uint8_t *Row = (uint8_t *)buffer->Memory;
    for (int y = 0; y < (int)buffer->Height; ++y) {
        uint32_t *Pixel = (uint32_t *)Row;
        for (int x = 0; x < (int)buffer->Width; ++x) {
            uint8_t R = (x - red_offset);
            uint8_t B = (x + green_offset);
            uint8_t G = (y + blue_offset);
            *Pixel++ = ((R << (8 * 2))|(G << (8 * 1))|B);
        }
        Row += Pitch;
    }
}

internal void Win32ResizeDIBSection(win32_bitmap_buffer *buffer,
                                    int width, int height)
{
    if (buffer->Memory) {
        VirtualFree(buffer->Memory, 0, MEM_RELEASE);
    }
    buffer->Width  = width;
    buffer->Height = height;
    buffer->BytePerPixel = 4;

    buffer->Info.bmiHeader.biSize        = sizeof(buffer->Info.bmiHeader);
    buffer->Info.bmiHeader.biWidth       = buffer->Width;
    buffer->Info.bmiHeader.biHeight      = -buffer->Height;
    buffer->Info.bmiHeader.biPlanes      = 1;
    buffer->Info.bmiHeader.biBitCount    = 32;
    buffer->Info.bmiHeader.biCompression = BI_RGB;

    int BitmapMemSize = (buffer->Width*buffer->Height)*buffer->BytePerPixel;
    buffer->Memory = VirtualAlloc(0, BitmapMemSize, MEM_COMMIT, PAGE_READWRITE);

    // Pitch = width*buffer->BytePerPixel;
    // RenderRectGradientBG(255, 255); TODO: clear to black
}

internal void Win32DisplayToWindow(win32_bitmap_buffer *buffer,
                                   HDC device_ctx,
                                   int WindowWidth,
                                   int WindowHeight,
                                   int x, int y,
                                   int width, int height)
{
    (void)width;
    (void)height;
    StretchDIBits(device_ctx,
                  x, y, WindowWidth, WindowHeight,
                  x, y, buffer->Width, buffer->Height,
                  buffer->Memory,
                  &buffer->Info,
                  DIB_RGB_COLORS,
                  SRCCOPY);
}

LRESULT CALLBACK Win32MainWindowCallback(HWND   window,
                                         UINT   msg,
                                         WPARAM w_param,
                                         LPARAM l_param)
{
    LRESULT Result = 0;

    switch (msg) {
    case WM_SIZE: {
    } break;
    case WM_DESTROY: {
        // NOTE: handle error recreate window
        G_Running = false;
    } break;
    case WM_CLOSE: {
        // NOTE: print message to user
        G_Running = false;
    } break;
    case WM_SYSKEYUP:
    case WM_SYSKEYDOWN:
    case WM_KEYUP:
    case WM_KEYDOWN: {
        uint16_t VKCode = w_param;
        bool WasDown = ((l_param & (1 << 30)) != 0);
        bool IsDown  = ((l_param & (1 << 31)) == 0);
        if (WasDown != IsDown) {
            if (VKCode == 'W') { }
            if (VKCode == 'A') { }
            if (VKCode == 'S') { }
            if (VKCode == 'D') { }
            if (VKCode == 'Q') { }
            if (VKCode == 'E') { }
            if (VKCode == VK_UP) { }
            if (VKCode == VK_DOWN) { }
            if (VKCode == VK_LEFT) { }
            if (VKCode == VK_RIGHT) { }
            if (VKCode == VK_ESCAPE) { }
            if (VKCode == VK_SPACE) {
                OutputDebugStringA("Escape: ");
                if (IsDown) {
                    OutputDebugStringA("Is Down\n");
                }
                if (WasDown) {
                    OutputDebugStringA("Was Down\n");
                }
            }
        }
        bool AltKeyWasDown = ((l_param & (1 << 29)) != 0);
        if (VKCode == VK_F4 && AltKeyWasDown) {
            G_Running = false;
        }
    } break;
    case WM_ACTIVATEAPP: {
        OutputDebugStringA("WM_ACTIVATEAPP\n");
    } break;
    case WM_PAINT: {
        PAINTSTRUCT Paint = {};
        int X      = Paint.rcPaint.left;
        int Y      = Paint.rcPaint.top;
        int Height = Paint.rcPaint.bottom - Paint.rcPaint.top;
        int Width  = Paint.rcPaint.right - Paint.rcPaint.left;

        HDC DeviceContext = BeginPaint(window, &Paint);
        win32_window_dimension Dimension = Win32GetWindowDimension(window);

        Win32DisplayToWindow(&G_BackBuffer,
                             DeviceContext,
                             Dimension.Width, Dimension.Height,
                             X, Y, Width, Height);
        EndPaint(window, &Paint);
    } break;
    default: {
        Result = DefWindowProc(window, msg, w_param, l_param);
    }
    }
    return Result;
}

int CALLBACK WinMain(HINSTANCE instance,
                     HINSTANCE prev_instance,
                     LPSTR     cmd_line,
                     int       show_code)
{
    (void)prev_instance;
    (void)cmd_line;
    (void)show_code;

    Win32LoadInput();

    WNDCLASS window_class = {};
    window_class.style       = CS_OWNDC|CS_HREDRAW|CS_VREDRAW;
    window_class.lpfnWndProc = Win32MainWindowCallback;
    window_class.hInstance   = instance;
    // hIcon;
    window_class.lpszClassName = "handmade_hero_window_class";

    Win32ResizeDIBSection(&G_BackBuffer, 1720, 722);

    if (RegisterClass(&window_class)) {
        HWND Window = CreateWindowEx(0,
                                     window_class.lpszClassName,
                                     "Handmade Hero",
                                     WS_OVERLAPPEDWINDOW|WS_VISIBLE,
                                     CW_USEDEFAULT, CW_USEDEFAULT,
                                     CW_USEDEFAULT, CW_USEDEFAULT,
                                     0, 0, instance, 0);
        if (Window) {
            // NOTE: Graphic test
            int XOffset = 0;
            int YOffset = 0;

            // NOTE: Sound test
            int SamplePerSec = 48000;
            int ToneHz       = 256;
            int ToneVolumn   = 6000;
            uint32_t RunningSampleIdx = 0;
            int SquareWavePeriod      = SamplePerSec/ToneHz;
            int HalfSquareWavePeriod  = SquareWavePeriod/2;
            int BytePerSample         = sizeof(int16_t)*2;
            int SecondaryBufferSize   = SamplePerSec*BytePerSample;
            MSG Message;

           Win32InitDSound(Window, SamplePerSec, SecondaryBufferSize);
           if (G_SecondaryBuffer) {
               // G_SecondaryBuffer->Play(0, 0, DSBPLAY_LOOPING);
           }

            while (G_Running) {
                while (PeekMessageA(&Message, 0, 0, 0, PM_REMOVE)) {
                    if (Message.message == WM_QUIT) G_Running = false;
                    TranslateMessage(&Message);
                    DispatchMessageA(&Message);
                }

                for (DWORD ctrl_idx = 0; ctrl_idx < XUSER_MAX_COUNT; ++ctrl_idx) {
                    XINPUT_STATE CtrlState;
                    if (XInputGetState(ctrl_idx, &CtrlState) == ERROR_SUCCESS) {
                        XINPUT_GAMEPAD *Pad = &CtrlState.Gamepad;
                        bool Up       = (Pad->wButtons & XINPUT_GAMEPAD_DPAD_UP);
                        bool Down     = (Pad->wButtons & XINPUT_GAMEPAD_DPAD_DOWN);
                        bool Left     = (Pad->wButtons & XINPUT_GAMEPAD_DPAD_LEFT);
                        bool Right    = (Pad->wButtons & XINPUT_GAMEPAD_DPAD_RIGHT);
                        bool Start    = (Pad->wButtons & XINPUT_GAMEPAD_START);
                        bool Back     = (Pad->wButtons & XINPUT_GAMEPAD_BACK);
                        bool LSholder = (Pad->wButtons & XINPUT_GAMEPAD_LEFT_SHOULDER);
                        bool RSholder = (Pad->wButtons & XINPUT_GAMEPAD_RIGHT_SHOULDER);
                        bool AButton  = (Pad->wButtons & XINPUT_GAMEPAD_A);
                        bool BButton  = (Pad->wButtons & XINPUT_GAMEPAD_B);
                        bool XButton  = (Pad->wButtons & XINPUT_GAMEPAD_X);
                        bool YButton  = (Pad->wButtons & XINPUT_GAMEPAD_Y);

                        int16_t StickX = Pad->sThumbLX;
                        int16_t StickY = Pad->sThumbLY;
                    } else {
                        // Controller is Not available
                    }
                }
                XINPUT_VIBRATION Vibration;
                Vibration.wLeftMotorSpeed = 6000;
                Vibration.wRightMotorSpeed = 6000;
                XInputSetState(0, &Vibration);

                RenderRectGradientBG(&G_BackBuffer, XOffset, XOffset, YOffset);

                if (G_SecondaryBuffer) {
                    DWORD PlayCurSor;
                    DWORD WriteCurSor;
                    if (SUCCEEDED(G_SecondaryBuffer->GetCurrentPosition(&PlayCurSor, &WriteCurSor))) {
                        DWORD ByteToLock = (RunningSampleIdx*BytePerSample) % SecondaryBufferSize;
                        DWORD ByteToWrite;
                        if (ByteToLock > PlayCurSor) {
                            ByteToWrite = (SecondaryBufferSize - ByteToLock);
                            ByteToWrite += PlayCurSor;
                        } else {
                            ByteToWrite = PlayCurSor - ByteToLock;
                        }

                        if (ByteToWrite > 0) {
                            VOID *Region1;
                            DWORD Region1Size;
                            VOID *Region2;
                            DWORD Region2Size;

                            if (SUCCEEDED(G_SecondaryBuffer->Lock(ByteToLock,
                                            ByteToWrite,
                                            &Region1, &Region1Size,
                                            &Region2, &Region2Size,
                                            0))) {

                                DWORD Region1SampleCount = Region1Size/BytePerSample;
                                int16_t *SampleOut = (int16_t *)Region1;
                               for (DWORD SampleIdx = 0; SampleIdx < Region1SampleCount; ++SampleIdx) {
                                   int16_t SampleValue;
                                   if (((RunningSampleIdx/HalfSquareWavePeriod) % 2) != 0) {
                                       SampleValue = ToneVolumn;
                                   } else {
                                       SampleValue = -ToneVolumn;
                                   }
                                   ++RunningSampleIdx;
                                   *SampleOut++ = SampleValue;
                                   *SampleOut++ = SampleValue;
                                }
                                DWORD Region2SampleCount = Region2Size/BytePerSample;
                                SampleOut = (int16_t *)Region2;
                               for (DWORD SampleIdx = 0; SampleIdx < Region2SampleCount; ++SampleIdx) {
                                   int16_t SampleValue;
                                   if (((RunningSampleIdx/HalfSquareWavePeriod) % 2) != 0) {
                                       SampleValue = ToneVolumn;
                                   } else {
                                       SampleValue = -ToneVolumn;
                                   }
                                   ++RunningSampleIdx;
                                   *SampleOut++ = SampleValue;
                                   *SampleOut++ = SampleValue;
                                }

                                G_SecondaryBuffer->Unlock(Region1, Region1Size,
                                        Region2, Region2Size);
                            }
                        }
                    }
                }

                HDC DeviceCtx = GetDC(Window);
                win32_window_dimension Dimension = Win32GetWindowDimension(Window);

                Win32DisplayToWindow(&G_BackBuffer,
                                     DeviceCtx,
                                     Dimension.Width, Dimension.Height,
                                     0, 0,
                                     Dimension.Width, Dimension.Height);
                ReleaseDC(Window, DeviceCtx);

                ++XOffset;
                YOffset += 2;
            }
        } else {
            // TODO: Logging System
        }
    } else {
        // TODO: Logging System
    }

    return 0;
}

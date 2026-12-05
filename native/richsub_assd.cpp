// RichSub Native libass Daemon (richsub-assd)
// Binary stdin/stdout protocol for pixel-accurate ASS/SSA subtitle rendering.
//
// Commands (little-endian):
//   'I' (0x49): INIT     [uint32 width][uint32 height]
//                        -> Reply: [uint8 'O']
//   'F' (0x46): FONT     [uint32 name_len][uint32 data_len][name bytes][data bytes]
//                        -> Reply: [uint8 'O']
//   'T' (0x54): TRACK    [uint32 data_len][utf8 ass bytes]
//                        -> Reply: [uint8 'O']
//   'R' (0x52): RENDER   [int64 time_ms][uint8 force]
//                        -> Reply:
//                           [uint8 status]  (0 = unchanged, 1 = empty, 2 = frame)
//                           If status == 2:
//                             [uint32 x][uint32 y][uint32 w][uint32 h][rgba bytes (w*h*4)]
//   'Q' (0x51): QUIT     -> exit(0)

#include <ass/ass.h>
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

static void ass_msg_cb(int /*level*/, const char* /*fmt*/, va_list /*va*/, void* /*data*/) {
    // Silence libass stdout/stderr noise so binary stdout stays clean.
}

static bool read_exact(void* buf, size_t n) {
    uint8_t* p = static_cast<uint8_t*>(buf);
    size_t got = 0;
    while (got < n) {
        size_t r = std::fread(p + got, 1, n - got, stdin);
        if (r == 0) return false;
        got += r;
    }
    return true;
}

static bool write_exact(const void* buf, size_t n) {
    const uint8_t* p = static_cast<const uint8_t*>(buf);
    size_t sent = 0;
    while (sent < n) {
        size_t w = std::fwrite(p + sent, 1, n - sent, stdout);
        if (w == 0) return false;
        sent += w;
    }
    return true;
}

static void write_u8(uint8_t v) {
    write_exact(&v, 1);
    std::fflush(stdout);
}

// Blend ASS_Image linked list into tight bounding box RGBA buffer (straight alpha for Canvas ImageData).
static void composite_images(
    ASS_Image* imgs,
    uint32_t frame_w,
    uint32_t frame_h,
    uint32_t& out_x,
    uint32_t& out_y,
    uint32_t& out_w,
    uint32_t& out_h,
    std::vector<uint8_t>& out_rgba
) {
    int min_x = static_cast<int>(frame_w);
    int min_y = static_cast<int>(frame_h);
    int max_x = 0;
    int max_y = 0;

    for (ASS_Image* img = imgs; img != nullptr; img = img->next) {
        if (img->w <= 0 || img->h <= 0) continue;
        int x0 = std::max(0, img->dst_x);
        int y0 = std::max(0, img->dst_y);
        int x1 = std::min(static_cast<int>(frame_w), img->dst_x + img->w);
        int y1 = std::min(static_cast<int>(frame_h), img->dst_y + img->h);
        if (x0 >= x1 || y0 >= y1) continue;
        min_x = std::min(min_x, x0);
        min_y = std::min(min_y, y0);
        max_x = std::max(max_x, x1);
        max_y = std::max(max_y, y1);
    }

    if (min_x >= max_x || min_y >= max_y) {
        out_x = out_y = out_w = out_h = 0;
        out_rgba.clear();
        return;
    }

    out_x = static_cast<uint32_t>(min_x);
    out_y = static_cast<uint32_t>(min_y);
    out_w = static_cast<uint32_t>(max_x - min_x);
    out_h = static_cast<uint32_t>(max_y - min_y);

    // Premultiplied accumulation buffer (float or uint32/uint8) for accurate alpha compositing.
    // Using uint8 premultiplied RGBA first, then un-premultiplying for HTML Canvas ImageData.
    out_rgba.assign(static_cast<size_t>(out_w) * out_h * 4, 0);

    for (ASS_Image* img = imgs; img != nullptr; img = img->next) {
        if (img->w <= 0 || img->h <= 0) continue;

        uint32_t c = img->color;
        uint32_t r = (c >> 24) & 0xFF;
        uint32_t g = (c >> 16) & 0xFF;
        uint32_t b = (c >> 8) & 0xFF;
        uint32_t a = 255 - (c & 0xFF); // libass color alpha is inverted (0 = opaque, 255 = transparent)
        if (a == 0) continue;

        int x0 = std::max(min_x, img->dst_x);
        int y0 = std::max(min_y, img->dst_y);
        int x1 = std::min(max_x, img->dst_x + img->w);
        int y1 = std::min(max_y, img->dst_y + img->h);
        if (x0 >= x1 || y0 >= y1) continue;

        for (int y = y0; y < y1; ++y) {
            const uint8_t* src_row = img->bitmap + static_cast<size_t>(y - img->dst_y) * img->stride + (x0 - img->dst_x);
            uint8_t* dst_row = out_rgba.data() + (static_cast<size_t>(y - min_y) * out_w + (x0 - min_x)) * 4;
            int count = x1 - x0;

            for (int i = 0; i < count; ++i, dst_row += 4) {
                uint32_t k = (static_cast<uint32_t>(src_row[i]) * a + 127) / 255;
                if (k == 0) continue;

                uint32_t inv_k = 255 - k;
                // Porter-Duff Source-Over in premultiplied space:
                // out_pm = src_pm + dst_pm * (1 - src_a)
                uint32_t sr = (r * k + 127) / 255;
                uint32_t sg = (g * k + 127) / 255;
                uint32_t sb = (b * k + 127) / 255;

                dst_row[0] = static_cast<uint8_t>(std::min<uint32_t>(255, sr + (dst_row[0] * inv_k + 127) / 255));
                dst_row[1] = static_cast<uint8_t>(std::min<uint32_t>(255, sg + (dst_row[1] * inv_k + 127) / 255));
                dst_row[2] = static_cast<uint8_t>(std::min<uint32_t>(255, sb + (dst_row[2] * inv_k + 127) / 255));
                dst_row[3] = static_cast<uint8_t>(std::min<uint32_t>(255, k + (dst_row[3] * inv_k + 127) / 255));
            }
        }
    }

    // Un-premultiply to straight RGBA for Canvas 2D ImageData
    size_t pixels = static_cast<size_t>(out_w) * out_h;
    for (size_t i = 0; i < pixels; ++i) {
        uint8_t* p = out_rgba.data() + i * 4;
        uint32_t alpha = p[3];
        if (alpha > 0 && alpha < 255) {
            p[0] = static_cast<uint8_t>(std::min<uint32_t>(255, (static_cast<uint32_t>(p[0]) * 255 + alpha / 2) / alpha));
            p[1] = static_cast<uint8_t>(std::min<uint32_t>(255, (static_cast<uint32_t>(p[1]) * 255 + alpha / 2) / alpha));
            p[2] = static_cast<uint8_t>(std::min<uint32_t>(255, (static_cast<uint32_t>(p[2]) * 255 + alpha / 2) / alpha));
        }
    }
}

int main() {
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
#endif

    ASS_Library* lib = ass_library_init();
    if (!lib) return 1;
    ass_set_message_cb(lib, ass_msg_cb, nullptr);
    ass_set_extract_fonts(lib, 1);

    ASS_Renderer* renderer = ass_renderer_init(lib);
    if (!renderer) {
        ass_library_done(lib);
        return 1;
    }

    uint32_t frame_w = 1280;
    uint32_t frame_h = 720;
    ass_set_frame_size(renderer, static_cast<int>(frame_w), static_cast<int>(frame_h));
    ass_set_storage_size(renderer, static_cast<int>(frame_w), static_cast<int>(frame_h));
    ass_set_fonts(renderer, nullptr, "sans-serif", ASS_FONTPROVIDER_AUTODETECT, nullptr, 1);

    ASS_Track* track = nullptr;
    std::vector<uint8_t> rgba_buf;

    uint8_t cmd = 0;
    while (read_exact(&cmd, 1)) {
        if (cmd == 'I') {
            uint32_t w = 0, h = 0;
            if (!read_exact(&w, 4) || !read_exact(&h, 4)) break;
            if (w > 0 && h > 0 && w <= 7680 && h <= 4320) {
                frame_w = w;
                frame_h = h;
                ass_set_frame_size(renderer, static_cast<int>(frame_w), static_cast<int>(frame_h));
                ass_set_storage_size(renderer, static_cast<int>(frame_w), static_cast<int>(frame_h));
            }
            write_u8('O');
        } else if (cmd == 'F') {
            uint32_t name_len = 0, data_len = 0;
            if (!read_exact(&name_len, 4) || !read_exact(&data_len, 4)) break;
            std::string name(name_len, '\0');
            std::vector<char> data(data_len);
            if (name_len > 0 && !read_exact(name.data(), name_len)) break;
            if (data_len > 0 && !read_exact(data.data(), data_len)) break;
            ass_add_font(lib, name.c_str(), data.data(), static_cast<int>(data_len));
            ass_set_fonts(renderer, nullptr, "sans-serif", ASS_FONTPROVIDER_AUTODETECT, nullptr, 1);
            write_u8('O');
        } else if (cmd == 'T') {
            uint32_t data_len = 0;
            if (!read_exact(&data_len, 4)) break;
            std::vector<char> data(data_len);
            if (data_len > 0 && !read_exact(data.data(), data_len)) break;
            if (track) {
                ass_free_track(track);
                track = nullptr;
            }
            if (data_len > 0) {
                track = ass_read_memory(lib, data.data(), data_len, nullptr);
            }
            write_u8('O');
        } else if (cmd == 'R') {
            int64_t time_ms = 0;
            uint8_t force = 0;
            if (!read_exact(&time_ms, 8) || !read_exact(&force, 1)) break;

            if (!track) {
                write_u8(1); // empty
                continue;
            }

            int detect_change = 0;
            ASS_Image* imgs = ass_render_frame(renderer, track, static_cast<long long>(time_ms), &detect_change);

            if (!force && detect_change == 0) {
                write_u8(0); // unchanged
                continue;
            }

            if (!imgs) {
                write_u8(1); // empty
                continue;
            }

            uint32_t rx = 0, ry = 0, rw = 0, rh = 0;
            composite_images(imgs, frame_w, frame_h, rx, ry, rw, rh, rgba_buf);
            if (rw == 0 || rh == 0) {
                write_u8(1); // empty
                continue;
            }

            uint8_t header[17];
            header[0] = 2; // frame
            std::memcpy(header + 1, &rx, 4);
            std::memcpy(header + 5, &ry, 4);
            std::memcpy(header + 9, &rw, 4);
            std::memcpy(header + 13, &rh, 4);
            if (!write_exact(header, sizeof(header))) break;
            if (!write_exact(rgba_buf.data(), rgba_buf.size())) break;
            std::fflush(stdout);
        } else if (cmd == 'Q') {
            break;
        } else {
            break;
        }
    }

    if (track) ass_free_track(track);
    ass_renderer_done(renderer);
    ass_library_done(lib);
    return 0;
}

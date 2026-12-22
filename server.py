#!/usr/bin/env python3
"""
Lightweight, zero-dependency static file server for Gaze Overlay Studio.
Termux-friendly: binds to 0.0.0.0:8080 by default so you can open it on
localhost or from another tablet/phone on the same LAN.
Includes HTTP Range (206 Partial Content) support for video seeking.
"""
import functools
import http.server
import os
import re
import socket
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
ROOT = os.path.dirname(os.path.abspath(__file__))
RANGE_RE = re.compile(r'^bytes=(\d*)-(\d*)$')


class StudioHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'application/javascript',
        '.mjs': 'application/javascript',
        '.css': 'text/css',
        '.wasm': 'application/wasm',
        '.json': 'application/json',
        '.webm': 'video/webm',
        '.mp4': 'video/mp4',
    }

    def end_headers(self):
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def send_head(self):
        range_header = self.headers.get('Range')
        if not range_header:
            return super().send_head()

        path = self.translate_path(self.path)
        if not os.path.isfile(path):
            return super().send_head()

        match = RANGE_RE.match(range_header.strip())
        if not match:
            return super().send_head()

        file_size = os.path.getsize(path)
        start_s, end_s = match.groups()
        if start_s == '' and end_s == '':
            return super().send_head()

        if start_s == '':
            # Suffix range: bytes=-N
            suffix_len = int(end_s)
            start = max(0, file_size - suffix_len)
            end = file_size - 1
        else:
            start = int(start_s)
            end = int(end_s) if end_s else file_size - 1

        if start >= file_size or start > end:
            self.send_response(416, 'Requested Range Not Satisfiable')
            self.send_header('Content-Range', f'bytes */{file_size}')
            self.end_headers()
            return None

        end = min(end, file_size - 1)
        length = end - start + 1
        ctype = self.guess_type(path)

        f = open(path, 'rb')
        f.seek(start)
        self.send_response(206, 'Partial Content')
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Range', f'bytes {start}-{end}/{file_size}')
        self.send_header('Content-Length', str(length))
        self.end_headers()
        self._range_remaining = length
        return f

    def copyfile(self, source, outputfile):
        remaining = getattr(self, '_range_remaining', None)
        if remaining is None:
            return super().copyfile(source, outputfile)

        chunk_size = 64 * 1024
        try:
            while remaining > 0:
                data = source.read(min(chunk_size, remaining))
                if not data:
                    break
                outputfile.write(data)
                remaining -= len(data)
        finally:
            self._range_remaining = None


def get_lan_ip():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(('8.8.8.8', 80))
            return s.getsockname()[0]
    except OSError:
        return None


if __name__ == '__main__':
    handler = functools.partial(StudioHandler, directory=ROOT)
    with http.server.ThreadingHTTPServer(('0.0.0.0', PORT), handler) as httpd:
        lan_ip = get_lan_ip()
        print('Gaze Overlay Studio is running:')
        print(f'  Local:   http://localhost:{PORT}')
        if lan_ip:
            print(f'  Network: http://{lan_ip}:{PORT}')
        print('Press Ctrl+C to stop.')
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print('\nStopped.')

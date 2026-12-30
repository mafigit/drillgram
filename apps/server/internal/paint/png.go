package paint

import (
	"bufio"
	"compress/zlib"
	"encoding/base64"
	"encoding/binary"
	"hash/crc32"
	"io"
	"sync"
)

// pieces are a text that grows without being copied.
type pieces [][]byte

const pieceBytes = 32 << 10

func (p *pieces) Write(text []byte) (int, error) {
	for rest := text; len(rest) > 0; {
		last := len(*p) - 1
		if last < 0 || len((*p)[last]) == cap((*p)[last]) {
			*p = append(*p, make([]byte, 0, pieceBytes))
			last++
		}
		room := (*p)[last]
		some := min(len(rest), cap(room)-len(room))
		(*p)[last] = append(room, rest[:some]...)
		rest = rest[some:]
	}
	return len(text), nil
}

// packLevel is how hard the pixels are packed: 6, the usual, makes a file 4 % smaller and takes twice as long.
const packLevel = 4

// packers are used again: each has a megabyte of tables.
var packers = sync.Pool{New: func() any {
	packer, _ := zlib.NewWriterLevel(io.Discard, packLevel)
	return packer
}}

// pngWriter writes a PNG in base64 while its rows come in.
type pngWriter struct {
	// without are the signs of the picture that no font of the painter has.
	without []string
	text    pieces
	base64  io.WriteCloser
	data    *bufio.Writer
	packer  *zlib.Writer
	// row is one of the picture's: how it is filtered (it is not), then three bytes a pixel.
	row []byte
	// left is how large the PNG may still get.
	left int64
	// tooLarge: it got larger.
	tooLarge bool
}

func newPNG(width, height uint32, most int64) *pngWriter {
	w := &pngWriter{row: make([]byte, 1+3*int(width)), left: most}
	w.base64 = base64.NewEncoder(base64.StdEncoding, &w.text)
	_, _ = io.WriteString(w.base64, "\x89PNG\r\n\x1a\n")
	head := binary.BigEndian.AppendUint32(nil, width)
	head = binary.BigEndian.AppendUint32(head, height)
	w.chunk("IHDR", append(head, 8, 2, 0, 0, 0)) // Eight bits each of red, green and blue.
	w.data = bufio.NewWriterSize(dataOf{w}, pieceBytes)
	w.packer = packers.Get().(*zlib.Writer)
	w.packer.Reset(w.data)
	return w
}

// rows takes the next rows, of four bytes a pixel.
func (w *pngWriter) rows(pixels []byte) {
	for wide := (len(w.row) - 1) / 3 * 4; len(pixels) >= wide; pixels = pixels[wide:] {
		to := w.row[1:]
		for from := pixels[:wide]; len(from) >= 4 && len(to) >= 3; from, to = from[4:], to[3:] {
			to[0], to[1], to[2] = from[0], from[1], from[2]
		}
		_, _ = w.packer.Write(w.row)
	}
}

// end gives the whole PNG in base64.
func (w *pngWriter) end() pieces {
	_ = w.packer.Close()
	_ = w.data.Flush()
	w.chunk("IEND", nil)
	_ = w.base64.Close()
	return w.text
}

// free gives the packer back, however the picture ended.
func (w *pngWriter) free() {
	w.packer.Reset(io.Discard)
	packers.Put(w.packer)
}

func (w *pngWriter) chunk(kind string, data []byte) {
	if w.left -= int64(len(data)); w.left < 0 {
		w.tooLarge = true
		return
	}
	sum := crc32.NewIEEE()
	both := io.MultiWriter(w.base64, sum)
	_ = binary.Write(w.base64, binary.BigEndian, uint32(len(data)))
	_, _ = io.WriteString(both, kind)
	_, _ = both.Write(data)
	_ = binary.Write(w.base64, binary.BigEndian, sum.Sum32())
}

// dataOf writes each piece it is given as a chunk of the picture's data.
type dataOf struct{ png *pngWriter }

func (d dataOf) Write(data []byte) (int, error) {
	d.png.chunk("IDAT", data)
	return len(data), nil
}

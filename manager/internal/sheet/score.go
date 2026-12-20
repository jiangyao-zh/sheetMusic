package sheet

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"

	"app/scores"

	"github.com/gin-gonic/gin"
)

// A published score belongs to the exact ordered set of photographed pages.
// Titles and metronome settings can change independently of that set.
type scoreManifest struct {
	ID      string      `json:"id"`
	XMLHash string      `json:"xmlHash"`
	Pages   []scorePage `json:"pages"`
}

type scorePage struct {
	ID        int    `json:"id"`
	Source    string `json:"source"`
	Cuts      []int  `json:"cuts"`
	ImageHash string `json:"imageHash"`
	BPM       int    `json:"bpm"`
	Image     []byte `json:"image,omitempty"`
}

func loadScoreManifest(dir fs.FS, work WorkExternal) (*scoreManifest, error) {
	data, err := fs.ReadFile(dir, "manifest.json")
	if err != nil {
		return nil, err
	}
	var manifest scoreManifest
	if err := json.Unmarshal(data, &manifest); err != nil {
		return nil, err
	}
	if manifest.ID != work.ID || len(work.Pages) == 0 || len(manifest.Pages) != len(work.Pages) {
		return nil, os.ErrNotExist
	}
	for i, sheet := range work.Pages {
		page := &manifest.Pages[i]
		if page.ID != sheet.ID || page.Source != sheet.ThumbUrl {
			return nil, os.ErrNotExist
		}
		if len(page.Cuts) < 2 || page.Cuts[0] < 0 {
			return nil, errors.New("invalid score page")
		}
		for j := 1; j < len(page.Cuts); j++ {
			if page.Cuts[j] <= page.Cuts[j-1] {
				return nil, errors.New("invalid score row")
			}
		}
		page.BPM = sheet.BPM
	}
	return &manifest, nil
}

func readScoreAsset(dir fs.FS, name, expected string) ([]byte, error) {
	data, err := fs.ReadFile(dir, name)
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256(data)
	if hex.EncodeToString(sum[:]) != expected {
		return nil, errors.New("inconsistent score assets")
	}
	return data, nil
}

func currentScore(work WorkExternal) (fs.FS, *scoreManifest, error) {
	// Keep the manifest and its assets together, even when an upload is incomplete.
	bundled, err := fs.Sub(scores.Assets, work.ID)
	if err != nil {
		return nil, nil, err
	}
	for _, dir := range []fs.FS{
		os.DirFS("web/scores/" + work.ID),
		os.DirFS("scores/" + work.ID),
		bundled,
	} {
		manifest, err := loadScoreManifest(dir, work)
		if err == nil {
			err = checkScoreFiles(dir, manifest)
		}
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		return dir, manifest, err
	}
	return nil, nil, fs.ErrNotExist
}

func checkScoreFiles(dir fs.FS, manifest *scoreManifest) error {
	if _, err := fs.Stat(dir, "score.musicxml"); err != nil {
		return err
	}
	for _, page := range manifest.Pages {
		if _, err := fs.Stat(dir, fmt.Sprintf("%d.png", page.ID)); err != nil {
			return err
		}
	}
	return nil
}

func (h *Handler) ListScores(c *gin.Context) {
	works, err := h.svc.ListExternalWorks()
	if err != nil {
		c.JSON(http.StatusInternalServerError, Response{Code: 500, Msg: "无法读取曲目"})
		return
	}
	keys := make([]string, 0, len(works))
	for _, work := range works {
		if _, _, err := currentScore(work); err == nil {
			keys = append(keys, work.ID)
		}
	}
	c.JSON(http.StatusOK, Response{Code: 200, Msg: "success", Data: keys})
}

func (h *Handler) PreviewScore(c *gin.Context) {
	h.sendScore(c, true)
}

// TV receives notation and page boundaries. The photo comparison stays in the manager.
func (h *Handler) TVScore(c *gin.Context) {
	h.sendScore(c, false)
}

func (h *Handler) sendScore(c *gin.Context, withScans bool) {
	works, err := h.svc.ListExternalWorks()
	if err != nil {
		c.JSON(http.StatusInternalServerError, Response{Code: 500, Msg: "无法读取曲目"})
		return
	}
	for _, work := range works {
		if work.ID != c.Param("key") {
			continue
		}
		dir, manifest, err := currentScore(work)
		if errors.Is(err, os.ErrNotExist) {
			break
		}
		if err != nil {
			c.JSON(http.StatusConflict, Response{Code: 409, Msg: "电子谱目录异常，请重新生成"})
			return
		}
		xml, err := readScoreAsset(dir, "score.musicxml", manifest.XMLHash)
		if err != nil {
			c.JSON(http.StatusConflict, Response{Code: 409, Msg: "电子谱文件已变化，请重新生成"})
			return
		}
		if withScans {
			for i := range manifest.Pages {
				page := &manifest.Pages[i]
				page.Image, err = readScoreAsset(dir, fmt.Sprintf("%d.png", page.ID), page.ImageHash)
				if err != nil {
					c.JSON(http.StatusConflict, Response{Code: 409, Msg: "清图文件已变化，请重新生成"})
					return
				}
			}
		}
		c.Header("Cache-Control", "private, no-store")
		c.JSON(http.StatusOK, Response{Code: 200, Msg: "success", Data: gin.H{
			"id": work.ID, "title": work.Title, "version": manifest.XMLHash, "pages": manifest.Pages, "musicxml": string(xml),
		}})
		return
	}
	c.JSON(http.StatusNotFound, Response{Code: 404, Msg: "电子谱尚未生成或曲目页序已变更"})
}

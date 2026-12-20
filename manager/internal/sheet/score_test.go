package sheet

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"app/scores"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestScoreFollowsOriginalPageOrder(t *testing.T) {
	dir := t.TempDir()
	manifest := `{"id":"work-1","pages":[
		{"id":9,"source":"/public/uploads/a.jpg","cuts":[0,57,150]},
		{"id":6,"source":"/public/uploads/b.jpg","cuts":[0,80]}
	]}`
	require.NoError(t, os.WriteFile(filepath.Join(dir, "manifest.json"), []byte(manifest), 0600))
	first := SheetExternal{ID: 9, ThumbUrl: "/public/uploads/a.jpg", BPM: 90}
	second := SheetExternal{ID: 6, ThumbUrl: "/public/uploads/b.jpg", BPM: 120}
	work := WorkExternal{ID: "work-1", Title: "改名后", Pages: []SheetExternal{first, second}}
	score, err := loadScoreManifest(os.DirFS(dir), work)
	require.NoError(t, err)
	require.Equal(t, 120, score.Pages[1].BPM)
	require.Equal(t, []int{0, 57, 150}, score.Pages[0].Cuts)

	// Neither a new grouping nor a replacement photograph can inherit the old score.
	for _, stale := range []WorkExternal{
		{ID: "sheet-1", Pages: work.Pages},
		{ID: work.ID, Pages: []SheetExternal{second, first}},
		{ID: work.ID, Pages: []SheetExternal{first}},
		{ID: work.ID, Pages: []SheetExternal{first, {ID: 6, ThumbUrl: "/public/uploads/other.jpg"}}},
	} {
		_, err = loadScoreManifest(os.DirFS(dir), stale)
		require.ErrorIs(t, err, os.ErrNotExist)
	}
}

func TestScoreRejectsMixedVersions(t *testing.T) {
	path := filepath.Join(t.TempDir(), "score.musicxml")
	content := []byte("<score-partwise/>")
	require.NoError(t, os.WriteFile(path, content, 0600))
	hash := fmt.Sprintf("%x", sha256.Sum256(content))
	got, err := readScoreAsset(os.DirFS(filepath.Dir(path)), filepath.Base(path), hash)
	require.NoError(t, err)
	require.Equal(t, content, got)
	require.NoError(t, os.WriteFile(path, []byte("changed"), 0600))
	_, err = readScoreAsset(os.DirFS(filepath.Dir(path)), filepath.Base(path), hash)
	require.Error(t, err)
}

func TestScoreRoutesRequireLogin(t *testing.T) {
	router := gin.New()
	RegisterRoutes(router, NewHandler(NewService(NewMockRepository())))
	for _, route := range []string{"/api/scores", "/api/scores/work-1", "/api/scores/sheet-1"} {
		res := httptest.NewRecorder()
		router.ServeHTTP(res, httptest.NewRequest(http.MethodGet, route, nil))
		require.Equal(t, http.StatusUnauthorized, res.Code)
	}
}

func TestBundledScoresWorkWithoutDeployedFiles(t *testing.T) {
	cwd, err := os.Getwd()
	require.NoError(t, err)
	require.NoError(t, os.Chdir(t.TempDir()))
	t.Cleanup(func() { require.NoError(t, os.Chdir(cwd)) })
	for _, id := range []string{"sheet-101", "sheet-110", "sheet-111", "work-1", "work-2"} {
		data, err := scores.Assets.ReadFile(id + "/manifest.json")
		require.NoError(t, err)
		var published scoreManifest
		require.NoError(t, json.Unmarshal(data, &published))
		work := WorkExternal{ID: id}
		for _, page := range published.Pages {
			work.Pages = append(work.Pages, SheetExternal{ID: page.ID, ThumbUrl: page.Source})
		}
		dir, manifest, err := currentScore(work)
		require.NoError(t, err)
		_, err = readScoreAsset(dir, "score.musicxml", manifest.XMLHash)
		require.NoError(t, err)
		for _, page := range manifest.Pages {
			_, err = readScoreAsset(dir, fmt.Sprintf("%d.png", page.ID), page.ImageHash)
			require.NoError(t, err)
		}
		work.Pages[0].ThumbUrl = "/public/uploads/replacement.jpg"
		_, _, err = currentScore(work)
		require.ErrorIs(t, err, os.ErrNotExist)
	}
}

func TestTVScoreUsesDeviceAuthAndCurrentEdition(t *testing.T) {
	t.Setenv("TV_DEVICE_SECRET", "test-device")
	cwd, err := os.Getwd()
	require.NoError(t, err)
	dir := t.TempDir()
	require.NoError(t, os.Chdir(dir))
	t.Cleanup(func() { require.NoError(t, os.Chdir(cwd)) })
	repo := NewMockRepository()
	repo.Sheets[7] = &Sheet{ID: 7, FilePath: "/public/uploads/7.jpg", BPM: 75}
	router := gin.New()
	RegisterRoutes(router, NewHandler(NewService(repo)))
	registerWeb(router)

	get := func(url, device string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, url, nil)
		req.Header.Set("X-TV-Device-Token", device)
		res := httptest.NewRecorder()
		router.ServeHTTP(res, req)
		return res
	}
	const endpoint = "/api/works/external/sheet-7/score"
	require.Equal(t, 401, get(endpoint, "").Code)
	require.Equal(t, 401, get(endpoint, "another-device").Code)
	require.Equal(t, 404, get(endpoint, "test-device").Code)
	require.Contains(t, get("/api/works/external", "").Body.String(), `"scoreVersion":""`)

	xml := []byte("<score-partwise/>")
	version := fmt.Sprintf("%x", sha256.Sum256(xml))
	manifest, err := json.Marshal(scoreManifest{
		ID: "sheet-7", XMLHash: version,
		Pages: []scorePage{{ID: 7, Source: "/public/uploads/7.jpg", Cuts: []int{10, 80}}},
	})
	require.NoError(t, err)
	require.NoError(t, os.MkdirAll("scores/sheet-7", 0700))
	require.NoError(t, os.WriteFile("scores/sheet-7/score.musicxml", xml, 0600))
	require.NoError(t, os.WriteFile("scores/sheet-7/manifest.json", manifest, 0600))
	require.NoError(t, os.WriteFile("scores/sheet-7/7.png", nil, 0600))
	require.Contains(t, get("/api/works/external", "").Body.String(), version)
	result := get(endpoint, "test-device")
	require.Equal(t, 200, result.Code)
	var response struct {
		Data struct {
			Version  string      `json:"version"`
			MusicXML string      `json:"musicxml"`
			Pages    []scorePage `json:"pages"`
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(result.Body.Bytes(), &response))
	require.Equal(t, version, response.Data.Version)
	require.Equal(t, string(xml), response.Data.MusicXML)
	require.Len(t, response.Data.Pages, 1)
	require.Equal(t, 75, response.Data.Pages[0].BPM)
	require.Empty(t, response.Data.Pages[0].Image)
	require.Equal(t, 401, get("/api/scores/sheet-7", "test-device").Code)

	// web/scores takes precedence, with its XML resolved from the same directory.
	webDir := filepath.Join("web", "scores", "sheet-7")
	require.NoError(t, os.MkdirAll(webDir, 0700))
	webXML := []byte("<score-partwise version=\"4.0\"/>")
	webVersion := fmt.Sprintf("%x", sha256.Sum256(webXML))
	webManifest, err := json.Marshal(scoreManifest{
		ID: "sheet-7", XMLHash: webVersion,
		Pages: []scorePage{{ID: 7, Source: "/public/uploads/7.jpg", Cuts: []int{10, 80}}},
	})
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(filepath.Join(webDir, "manifest.json"), webManifest, 0600))
	require.Contains(t, get("/api/works/external", "").Body.String(), version)
	require.NoError(t, os.WriteFile(filepath.Join(webDir, "7.png"), nil, 0600))
	require.NoError(t, os.WriteFile(filepath.Join(webDir, "score.musicxml"), webXML, 0600))
	require.NoError(t, os.WriteFile(filepath.Join("web", "sheets.html"), []byte("library"), 0600))
	require.Contains(t, get("/api/works/external", "").Body.String(), webVersion)
	result = get(endpoint, "test-device")
	require.Equal(t, http.StatusOK, result.Code)
	require.NoError(t, json.Unmarshal(result.Body.Bytes(), &response))
	require.Equal(t, string(webXML), response.Data.MusicXML)
	require.Equal(t, http.StatusNotFound, get("/web/scores/sheet-7/score.musicxml", "").Code)
	require.Equal(t, http.StatusOK, get("/web/sheets.html", "").Code)

	repo.Sheets[7].FilePath = "/public/uploads/replacement.jpg"
	require.Equal(t, 404, get(endpoint, "test-device").Code)
}

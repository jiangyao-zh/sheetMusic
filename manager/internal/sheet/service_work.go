package sheet

import (
	"errors"
	"io"
	"mime/multipart"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

func (s *serviceImpl) CreateWork(title string, sheetIDs []int) (*WorkDetail, error) {
	title = strings.TrimSpace(title)
	if title == "" {
		return nil, errors.New("title required")
	}
	if err := s.ensureSheetsExist(sheetIDs); err != nil {
		return nil, err
	}
	work := &Work{Title: title, SortOrder: s.minSheetSort(sheetIDs)}
	if err := s.repo.CreateWork(work); err != nil {
		return nil, err
	}
	if err := s.repo.ReplaceWorkPages(work.ID, sheetIDs); err != nil {
		_ = s.repo.DeleteWork(work.ID)
		return nil, err
	}
	return s.workDetail(work.ID)
}

func (s *serviceImpl) UpdateWork(id int, title string, sheetIDs []int) (*WorkDetail, error) {
	title = strings.TrimSpace(title)
	if title == "" {
		return nil, errors.New("title required")
	}
	existing, err := s.repo.GetWorkByID(id)
	if err != nil || existing == nil {
		return nil, errors.New("work not found")
	}
	if err := s.ensureSheetsExist(sheetIDs); err != nil {
		return nil, err
	}
	if err := s.repo.UpdateWorkTitle(id, title, existing.SortOrder); err != nil {
		return nil, err
	}
	if err := s.repo.ReplaceWorkPages(id, sheetIDs); err != nil {
		return nil, err
	}
	return s.workDetail(id)
}

func (s *serviceImpl) UpdateWorkSort(id int, order int) error {
	work, err := s.repo.GetWorkByID(id)
	if err != nil || work == nil {
		return errors.New("work not found")
	}
	return s.repo.UpdateWorkTitle(id, work.Title, order)
}

func (s *serviceImpl) DeleteWork(id int) error {
	if _, err := s.repo.GetWorkByID(id); err != nil {
		return errors.New("work not found")
	}
	accs, err := s.repo.ListAccompaniments()
	if err != nil {
		return err
	}
	if err := s.repo.DeleteWork(id); err != nil {
		return err
	}
	for _, acc := range accs {
		if acc.WorkID == id && acc.FilePath != "" {
			os.Remove(strings.TrimPrefix(acc.FilePath, "/"))
		}
	}
	return nil
}

func (s *serviceImpl) ListWorks() ([]*WorkDetail, error) {
	works, err := s.repo.GetWorks()
	if err != nil {
		return nil, err
	}
	details := make([]*WorkDetail, 0, len(works))
	for _, work := range works {
		detail, err := s.workDetail(work.ID)
		if err != nil {
			return nil, err
		}
		details = append(details, detail)
	}
	return details, nil
}

func (s *serviceImpl) UploadAccompaniment(workID int, title string, file *multipart.FileHeader, makeDefault bool) (*Accompaniment, error) {
	if _, err := s.repo.GetWorkByID(workID); err != nil {
		return nil, errors.New("work not found")
	}
	ext := strings.ToLower(filepath.Ext(file.Filename))
	if ext != ".mp3" && ext != ".m4a" && ext != ".aac" && ext != ".wav" {
		return nil, errors.New("only mp3/m4a/aac/wav files are allowed")
	}
	if file.Size > 80*1024*1024 {
		return nil, errors.New("file size exceeds 80MB")
	}
	title = strings.TrimSpace(title)
	if title == "" {
		title = strings.TrimSuffix(file.Filename, filepath.Ext(file.Filename))
	}

	uploadDir := "public/uploads/accompaniments"
	if err := os.MkdirAll(uploadDir, os.ModePerm); err != nil {
		return nil, err
	}
	filename := time.Now().Format("20060102150405") + "_" + filepath.Base(file.Filename)
	filePath := filepath.Join(uploadDir, filename)

	src, err := file.Open()
	if err != nil {
		return nil, err
	}
	defer src.Close()
	dst, err := os.Create(filePath)
	if err != nil {
		return nil, err
	}
	defer dst.Close()
	if _, err = io.Copy(dst, src); err != nil {
		os.Remove(filePath)
		return nil, err
	}

	existing, err := s.repo.ListAccompaniments()
	if err != nil {
		os.Remove(filePath)
		return nil, err
	}
	hasAny := false
	for _, item := range existing {
		if item.WorkID == workID {
			hasAny = true
			break
		}
	}
	item := &Accompaniment{
		WorkID:    workID,
		Title:     title,
		FilePath:  "/" + filepath.ToSlash(filePath),
		IsDefault: makeDefault || !hasAny,
	}
	if err := s.repo.CreateAccompaniment(item); err != nil {
		os.Remove(filePath)
		return nil, err
	}
	return item, nil
}

func (s *serviceImpl) SetDefaultAccompaniment(workID int, accompanimentID int) error {
	if _, err := s.repo.GetWorkByID(workID); err != nil {
		return errors.New("work not found")
	}
	return s.repo.SetDefaultAccompaniment(workID, accompanimentID)
}

func (s *serviceImpl) DeleteAccompaniment(id int) error {
	item, err := s.repo.GetAccompanimentByID(id)
	if err != nil {
		return errors.New("accompaniment not found")
	}
	if err := s.repo.DeleteAccompaniment(id); err != nil {
		return err
	}
	if item.FilePath != "" {
		os.Remove(strings.TrimPrefix(item.FilePath, "/"))
	}
	if !item.IsDefault {
		return nil
	}
	remaining, err := s.repo.ListAccompaniments()
	if err != nil {
		return err
	}
	for _, next := range remaining {
		if next.WorkID == item.WorkID {
			return s.repo.SetDefaultAccompaniment(item.WorkID, next.ID)
		}
	}
	return nil
}

func (s *serviceImpl) ListExternalWorks() ([]WorkExternal, error) {
	sheets, err := s.repo.GetSheets("")
	if err != nil {
		return nil, err
	}
	sheetByID := map[int]*Sheet{}
	for _, item := range sheets {
		sheetByID[item.ID] = item
	}
	pages, err := s.repo.ListWorkPages()
	if err != nil {
		return nil, err
	}
	accs, err := s.repo.ListAccompaniments()
	if err != nil {
		return nil, err
	}
	works, err := s.repo.GetWorks()
	if err != nil {
		return nil, err
	}

	usedSheets := map[int]bool{}
	pagesByWork := map[int][]*WorkPage{}
	for _, page := range pages {
		pagesByWork[page.WorkID] = append(pagesByWork[page.WorkID], page)
		usedSheets[page.SheetID] = true
	}
	accByWork := map[int][]*Accompaniment{}
	for _, acc := range accs {
		accByWork[acc.WorkID] = append(accByWork[acc.WorkID], acc)
	}

	result := make([]WorkExternal, 0, len(works)+len(sheets))
	for _, work := range works {
		item := WorkExternal{
			ID:             workExternalID(work.ID),
			Title:          work.Title,
			SortOrder:      work.SortOrder,
			Pages:          make([]SheetExternal, 0),
			Accompaniments: make([]AccompanimentExternal, 0),
		}
		for _, page := range pagesByWork[work.ID] {
			sheet := sheetByID[page.SheetID]
			if sheet == nil {
				continue
			}
			item.Pages = append(item.Pages, toSheetExternal(sheet))
		}
		if len(item.Pages) == 0 {
			continue
		}
		for _, acc := range accByWork[work.ID] {
			item.Accompaniments = append(item.Accompaniments, AccompanimentExternal{
				ID:        acc.ID,
				Title:     acc.Title,
				FileUrl:   acc.FilePath,
				IsDefault: acc.IsDefault,
			})
		}
		result = append(result, item)
	}
	for _, sheet := range sheets {
		if usedSheets[sheet.ID] {
			continue
		}
		result = append(result, WorkExternal{
			ID:             sheetExternalID(sheet.ID),
			Title:          sheet.Title,
			SortOrder:      sheet.SortOrder,
			Pages:          []SheetExternal{toSheetExternal(sheet)},
			Accompaniments: []AccompanimentExternal{},
		})
	}
	sort.SliceStable(result, func(i, j int) bool {
		if result[i].SortOrder != result[j].SortOrder {
			return result[i].SortOrder < result[j].SortOrder
		}
		return result[i].ID < result[j].ID
	})
	return result, nil
}

func (s *serviceImpl) ensureSheetsExist(sheetIDs []int) error {
	if len(sheetIDs) == 0 {
		return errors.New("at least one page is required")
	}
	seen := map[int]bool{}
	for _, id := range sheetIDs {
		if id <= 0 || seen[id] {
			return errors.New("invalid sheet id")
		}
		seen[id] = true
		sheet, err := s.repo.GetSheetByID(id)
		if err != nil || sheet == nil {
			return errors.New("sheet not found")
		}
	}
	return nil
}

func (s *serviceImpl) minSheetSort(sheetIDs []int) int {
	sortOrder := 0
	for i, id := range sheetIDs {
		sheet, err := s.repo.GetSheetByID(id)
		if err != nil || sheet == nil {
			continue
		}
		if i == 0 || sheet.SortOrder < sortOrder {
			sortOrder = sheet.SortOrder
		}
	}
	return sortOrder
}

func (s *serviceImpl) workDetail(id int) (*WorkDetail, error) {
	work, err := s.repo.GetWorkByID(id)
	if err != nil || work == nil {
		return nil, errors.New("work not found")
	}
	pages, err := s.repo.ListWorkPages()
	if err != nil {
		return nil, err
	}
	accs, err := s.repo.ListAccompaniments()
	if err != nil {
		return nil, err
	}
	detail := &WorkDetail{
		ID:             work.ID,
		Title:          work.Title,
		SortOrder:      work.SortOrder,
		Pages:          make([]*Sheet, 0),
		Accompaniments: make([]*Accompaniment, 0),
	}
	for _, page := range pages {
		if page.WorkID != id {
			continue
		}
		sheet, err := s.repo.GetSheetByID(page.SheetID)
		if err != nil || sheet == nil {
			continue
		}
		detail.Pages = append(detail.Pages, sheet)
	}
	for _, acc := range accs {
		if acc.WorkID == id {
			detail.Accompaniments = append(detail.Accompaniments, acc)
		}
	}
	return detail, nil
}

func toSheetExternal(sheet *Sheet) SheetExternal {
	return SheetExternal{
		ID:              sheet.ID,
		Title:           sheet.Title,
		ThumbUrl:        sheet.FilePath,
		BPM:             sheet.BPM,
		BeatNumerator:   sheet.BeatNumerator,
		BeatDenominator: sheet.BeatDenominator,
		UploadTime:      sheet.CreatedAt,
		UpdatedAt:       sheet.UpdatedAt,
	}
}

func workExternalID(id int) string {
	return "work-" + itoa(id)
}

func sheetExternalID(id int) string {
	return "sheet-" + itoa(id)
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	buf := make([]byte, 0, 12)
	for n > 0 {
		buf = append([]byte{byte('0' + n%10)}, buf...)
		n /= 10
	}
	if neg {
		buf = append([]byte{'-'}, buf...)
	}
	return string(buf)
}

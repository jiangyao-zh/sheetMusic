package sheet

import (
	"errors"
)

type MockRepository struct {
	Users          map[string]*User
	Sheets         map[int]*Sheet
	SheetTitle     map[string]bool
	Works          map[int]*Work
	WorkPages      []*WorkPage
	Accompaniments []*Accompaniment
	NextID         int
}

func NewMockRepository() *MockRepository {
	return &MockRepository{
		Users:          make(map[string]*User),
		Sheets:         make(map[int]*Sheet),
		SheetTitle:     make(map[string]bool),
		Works:          make(map[int]*Work),
		WorkPages:      make([]*WorkPage, 0),
		Accompaniments: make([]*Accompaniment, 0),
		NextID:         1,
	}
}

func (m *MockRepository) GetUserByUsername(username string) (*User, error) {
	if user, ok := m.Users[username]; ok {
		return user, nil
	}
	return nil, nil
}

func (m *MockRepository) CreateUser(user *User) error {
	user.ID = m.NextID
	m.NextID++
	m.Users[user.Username] = user
	return nil
}

func (m *MockRepository) UpdateUserPasswordHash(id int, passwordHash string) error {
	for _, user := range m.Users {
		if user.ID == id {
			user.PasswordHash = passwordHash
			return nil
		}
	}
	return errors.New("not found")
}

func (m *MockRepository) CreateSheet(sheet *Sheet) error {
	sheet.ID = m.NextID
	m.NextID++
	m.Sheets[sheet.ID] = sheet
	m.SheetTitle[sheet.Title] = true
	return nil
}

func (m *MockRepository) GetSheets(keyword string) ([]*Sheet, error) {
	var list []*Sheet
	for _, s := range m.Sheets {
		list = append(list, s)
	}
	return list, nil
}

func (m *MockRepository) GetSheetByID(id int) (*Sheet, error) {
	if s, ok := m.Sheets[id]; ok {
		return s, nil
	}
	return nil, errors.New("not found")
}

func (m *MockRepository) UpdateSheetSort(id int, sortOrder int) error {
	if s, ok := m.Sheets[id]; ok {
		s.SortOrder = sortOrder
		return nil
	}
	return errors.New("not found")
}

func (m *MockRepository) UpdateSheet(id int, title string, bpm int, beatNumerator int, beatDenominator int) error {
	if s, ok := m.Sheets[id]; ok {
		delete(m.SheetTitle, s.Title)
		s.Title = title
		s.BPM = bpm
		s.BeatNumerator = beatNumerator
		s.BeatDenominator = beatDenominator
		m.SheetTitle[title] = true
		return nil
	}
	return errors.New("not found")
}

func (m *MockRepository) UpdateSheetMetronome(id int, bpm int, beatNumerator int, beatDenominator int) error {
	if s, ok := m.Sheets[id]; ok {
		s.BPM = bpm
		s.BeatNumerator = beatNumerator
		s.BeatDenominator = beatDenominator
		return nil
	}
	return errors.New("not found")
}

func (m *MockRepository) DeleteSheet(id int) error {
	if s, ok := m.Sheets[id]; ok {
		delete(m.SheetTitle, s.Title)
		delete(m.Sheets, id)
		return nil
	}
	return errors.New("not found")
}

func (m *MockRepository) CheckTitleExists(title string) (bool, error) {
	return m.SheetTitle[title], nil
}

func (m *MockRepository) CreateWork(work *Work) error {
	work.ID = m.NextID
	m.NextID++
	m.Works[work.ID] = work
	return nil
}

func (m *MockRepository) GetWorks() ([]*Work, error) {
	list := make([]*Work, 0, len(m.Works))
	for _, work := range m.Works {
		list = append(list, work)
	}
	return list, nil
}

func (m *MockRepository) GetWorkByID(id int) (*Work, error) {
	if work, ok := m.Works[id]; ok {
		return work, nil
	}
	return nil, errors.New("not found")
}

func (m *MockRepository) UpdateWorkTitle(id int, title string, sortOrder int) error {
	work, ok := m.Works[id]
	if !ok {
		return errors.New("not found")
	}
	work.Title = title
	work.SortOrder = sortOrder
	return nil
}

func (m *MockRepository) DeleteWork(id int) error {
	if _, ok := m.Works[id]; !ok {
		return errors.New("not found")
	}
	delete(m.Works, id)
	pages := make([]*WorkPage, 0)
	for _, page := range m.WorkPages {
		if page.WorkID != id {
			pages = append(pages, page)
		}
	}
	m.WorkPages = pages
	accs := make([]*Accompaniment, 0)
	for _, acc := range m.Accompaniments {
		if acc.WorkID != id {
			accs = append(accs, acc)
		}
	}
	m.Accompaniments = accs
	return nil
}

func (m *MockRepository) ReplaceWorkPages(workID int, sheetIDs []int) error {
	pages := make([]*WorkPage, 0)
	wanted := map[int]bool{}
	for _, id := range sheetIDs {
		wanted[id] = true
	}
	for _, page := range m.WorkPages {
		if page.WorkID == workID || wanted[page.SheetID] {
			continue
		}
		pages = append(pages, page)
	}
	for i, sheetID := range sheetIDs {
		pages = append(pages, &WorkPage{ID: m.NextID, WorkID: workID, SheetID: sheetID, PageIndex: i})
		m.NextID++
	}
	m.WorkPages = pages
	return nil
}

func (m *MockRepository) ListWorkPages() ([]*WorkPage, error) {
	return m.WorkPages, nil
}

func (m *MockRepository) CreateAccompaniment(item *Accompaniment) error {
	if item.IsDefault {
		for _, acc := range m.Accompaniments {
			if acc.WorkID == item.WorkID {
				acc.IsDefault = false
			}
		}
	}
	item.ID = m.NextID
	m.NextID++
	m.Accompaniments = append(m.Accompaniments, item)
	return nil
}

func (m *MockRepository) ListAccompaniments() ([]*Accompaniment, error) {
	return m.Accompaniments, nil
}

func (m *MockRepository) GetAccompanimentByID(id int) (*Accompaniment, error) {
	for _, acc := range m.Accompaniments {
		if acc.ID == id {
			return acc, nil
		}
	}
	return nil, errors.New("not found")
}

func (m *MockRepository) SetDefaultAccompaniment(workID int, accompanimentID int) error {
	found := false
	for _, acc := range m.Accompaniments {
		if acc.WorkID != workID {
			continue
		}
		acc.IsDefault = acc.ID == accompanimentID
		if acc.ID == accompanimentID {
			found = true
		}
	}
	if !found {
		return errors.New("accompaniment not found")
	}
	return nil
}

func (m *MockRepository) DeleteAccompaniment(id int) error {
	next := make([]*Accompaniment, 0)
	found := false
	for _, acc := range m.Accompaniments {
		if acc.ID == id {
			found = true
			continue
		}
		next = append(next, acc)
	}
	if !found {
		return errors.New("not found")
	}
	m.Accompaniments = next
	return nil
}

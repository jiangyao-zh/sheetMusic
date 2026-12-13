package sheet

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"golang.org/x/crypto/bcrypt"
)

func TestService_Login(t *testing.T) {
	repo := NewMockRepository()
	hash, _ := bcrypt.GenerateFromPassword([]byte("123456"), bcrypt.DefaultCost)
	repo.Users["jiangyiyi"] = &User{ID: 1, Username: "jiangyiyi", PasswordHash: string(hash)}

	svc := NewService(repo)

	token, err := svc.Login("jiangyiyi", "123456")
	assert.NoError(t, err)
	assert.NotEmpty(t, token)

	token, err = svc.Login("jiangyiyi", "wrongpass")
	assert.Error(t, err)
	assert.Empty(t, token)

	token, err = svc.Login("unknown", "123456")
	assert.Error(t, err)
	assert.Empty(t, token)
}

func TestService_LoginPlaintextPasswordMigrate(t *testing.T) {
	repo := NewMockRepository()
	repo.Users["jiangyiyi"] = &User{ID: 1, Username: "jiangyiyi", PasswordHash: "123456"}
	svc := NewService(repo)

	token, err := svc.Login("jiangyiyi", "123456")
	assert.NoError(t, err)
	assert.NotEmpty(t, token)
	assert.NotEqual(t, "123456", repo.Users["jiangyiyi"].PasswordHash)
}

func TestService_LoginAutoCreateDefaultUser(t *testing.T) {
	repo := NewMockRepository()
	svc := NewService(repo)

	token, err := svc.Login("jiangyiyi", "123456")
	assert.NoError(t, err)
	assert.NotEmpty(t, token)
	assert.NotNil(t, repo.Users["jiangyiyi"])
}

func TestService_LoginResetDefaultUserWrongHash(t *testing.T) {
	repo := NewMockRepository()
	hash, _ := bcrypt.GenerateFromPassword([]byte("another-password"), bcrypt.DefaultCost)
	repo.Users["jiangyiyi"] = &User{ID: 1, Username: "jiangyiyi", PasswordHash: string(hash)}
	svc := NewService(repo)

	token, err := svc.Login("jiangyiyi", "123456")
	assert.NoError(t, err)
	assert.NotEmpty(t, token)
	assert.NotEqual(t, string(hash), repo.Users["jiangyiyi"].PasswordHash)
}

func TestService_SheetOperations(t *testing.T) {
	repo := NewMockRepository()
	svc := NewService(repo)

	repo.CreateSheet(&Sheet{Title: "test1", FilePath: "/test1.jpg", ThumbPath: "/thumb1.jpg", BPM: 80, BeatNumerator: 4, BeatDenominator: 4, UploadUserID: 1})

	sheets, err := svc.ListSheets("")
	assert.NoError(t, err)
	assert.Len(t, sheets, 1)

	err = svc.UpdateSheet(sheets[0].ID, "new_title", 96, 3, 8)
	assert.NoError(t, err)
	assert.True(t, repo.SheetTitle["new_title"])
	assert.Equal(t, 96, repo.Sheets[sheets[0].ID].BPM)
	assert.Equal(t, 3, repo.Sheets[sheets[0].ID].BeatNumerator)
	assert.Equal(t, 8, repo.Sheets[sheets[0].ID].BeatDenominator)

	repo.CreateSheet(&Sheet{Title: "existing_title", FilePath: "/test2.jpg", ThumbPath: "/thumb2.jpg", BPM: 88, BeatNumerator: 4, BeatDenominator: 4, UploadUserID: 1})
	err = svc.UpdateSheet(sheets[0].ID, "existing_title", 88, 4, 4)
	assert.Error(t, err)

	err = svc.UpdateSortOrder(sheets[0].ID, 5)
	assert.NoError(t, err)
	assert.Equal(t, 5, repo.Sheets[sheets[0].ID].SortOrder)

	err = svc.DeleteSheet(sheets[0].ID)
	assert.NoError(t, err)
	assert.Nil(t, repo.Sheets[sheets[0].ID])

	extSheets, err := svc.ListExternal()
	assert.NoError(t, err)
	assert.Len(t, extSheets, 1)
	assert.Equal(t, "existing_title", extSheets[0].Title)
	assert.Equal(t, 88, extSheets[0].BPM)
	assert.Equal(t, 4, extSheets[0].BeatNumerator)
	assert.Equal(t, 4, extSheets[0].BeatDenominator)
	assert.Equal(t, "/test2.jpg", extSheets[0].ThumbUrl)
}

func TestService_UpdateMetronome(t *testing.T) {
	repo := NewMockRepository()
	svc := NewService(repo)
	repo.CreateSheet(&Sheet{
		Title:           "metro",
		FilePath:        "/metro.jpg",
		ThumbPath:       "/metro.jpg",
		BPM:             80,
		BeatNumerator:   4,
		BeatDenominator: 4,
		UploadUserID:    1,
	})

	err := svc.UpdateMetronome(1, 112, 3, 8)
	assert.NoError(t, err)
	assert.Equal(t, 112, repo.Sheets[1].BPM)
	assert.Equal(t, 3, repo.Sheets[1].BeatNumerator)
	assert.Equal(t, 8, repo.Sheets[1].BeatDenominator)
	assert.Equal(t, "metro", repo.Sheets[1].Title)

	err = svc.UpdateMetronome(1, 10, 4, 4)
	assert.Error(t, err)

	err = svc.UpdateMetronome(99, 90, 4, 4)
	assert.Error(t, err)
}

func TestService_ListExternalWorksGroupsPages(t *testing.T) {
	repo := NewMockRepository()
	svc := NewService(repo)
	assert.NoError(t, repo.CreateSheet(&Sheet{Title: "p1", FilePath: "/a.jpg", BPM: 80, BeatNumerator: 4, BeatDenominator: 4, SortOrder: 5}))
	assert.NoError(t, repo.CreateSheet(&Sheet{Title: "p2", FilePath: "/b.jpg", BPM: 90, BeatNumerator: 3, BeatDenominator: 4, SortOrder: 8}))
	assert.NoError(t, repo.CreateSheet(&Sheet{Title: "solo", FilePath: "/c.jpg", BPM: 60, BeatNumerator: 4, BeatDenominator: 4, SortOrder: 1}))

	detail, err := svc.CreateWork("练习曲", []int{1, 2})
	assert.NoError(t, err)
	assert.Len(t, detail.Pages, 2)
	assert.Equal(t, 5, detail.SortOrder)

	assert.NoError(t, repo.CreateAccompaniment(&Accompaniment{
		WorkID: detail.ID, Title: "钢琴", FilePath: "/public/uploads/accompaniments/a.mp3", IsDefault: true,
	}))

	works, err := svc.ListExternalWorks()
	assert.NoError(t, err)
	assert.Len(t, works, 2)
	assert.Equal(t, "solo", works[0].Title)
	assert.Equal(t, 5, works[1].SortOrder)

	var grouped, loose *WorkExternal
	for i := range works {
		if works[i].ID == "work-"+itoa(detail.ID) {
			grouped = &works[i]
		}
		if works[i].Title == "solo" {
			loose = &works[i]
		}
	}
	if assert.NotNil(t, grouped) {
		assert.Len(t, grouped.Pages, 2)
		assert.Equal(t, "p1", grouped.Pages[0].Title)
		assert.Len(t, grouped.Accompaniments, 1)
		assert.True(t, grouped.Accompaniments[0].IsDefault)
	}
	if assert.NotNil(t, loose) {
		assert.Len(t, loose.Pages, 1)
		assert.Empty(t, loose.Accompaniments)
	}

	assert.NoError(t, svc.UpdateWorkSort(detail.ID, 0))
	updated, err := svc.UpdateWork(detail.ID, "练习曲", []int{1, 2})
	assert.NoError(t, err)
	assert.Equal(t, 0, updated.SortOrder)
}

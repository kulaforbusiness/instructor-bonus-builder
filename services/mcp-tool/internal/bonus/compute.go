package bonus

import "errors"

// The Go input/output types mirror @bonus-builder/engine. The Compute port (the
// remaining work) must produce output byte-identical to the TS engine on the
// shared golden fixtures — see the parity contract in README.md.

type ClassRow struct {
	ClassSessionID    string
	InstructorStaffID string
	InstructorName    string
	LocationID        string
	Weekday           int
	Hour              int
	ClassTemplateID   string
	ClassName         string
	Capacity          *int
	AttendedCount     int
}

type AttendanceRow struct {
	MemberID       string
	ClassSessionID string
}

type Levers struct {
	Retention             bool
	Capacity              bool
	TimeslotNormalisation bool
	AboveBaselineCut      bool
	MinClassesGuard       bool
}

type Params struct {
	Pool              float64
	PoolMode          string // "fixed_dollar" | "percent_of_payroll"
	WeightRetention   float64
	WeightCapacity    float64
	PayPerClass       float64
	SuperRate         float64
	Levers            Levers
	MinBaselineObs    int
	MinClasses        int
	AboveBaselineMode string // "ratio_gt_1" | "blended_gt_studio_mean"
}

type Input struct {
	PeriodLabel       string
	Classes           []ClassRow
	Attendance        []AttendanceRow
	ReturnedMemberIDs []string
	Params            Params
}

type ResultRow struct {
	InstructorStaffID string
	InstructorName    string
	Classes           int
	RetentionPct      *float64
	CapacityPct       *float64
	Score             float64
	DrawAboveSlot     *float64
	AboveBaseline     bool
	BonusDollars      float64
	Flags             []string
}

type Result struct {
	PeriodLabel     string
	Pool            float64
	Rows            []ResultRow
	PoolAllocated   float64
	PoolUnallocated float64
	ParamsHash      string
	Notes           []string
}

// ErrNotPorted marks the unported part of the engine. The allocation core
// (AllocatePoolCents) and the SQL are done and tested; the metric/baseline/blend
// port is the remaining Phase-2 work, to be validated against the TS golden
// fixtures before this tool is registered in kula-intelligence.
var ErrNotPorted = errors.New("bonus.Compute: port the metric/baseline/blend from packages/engine and validate against the golden fixtures")

// Compute is the deterministic entry point the MCP tool will call. Port the body
// from packages/engine/src/engine.ts; keep it byte-identical on the fixtures.
func Compute(_ Input) (Result, error) {
	return Result{}, ErrNotPorted
}

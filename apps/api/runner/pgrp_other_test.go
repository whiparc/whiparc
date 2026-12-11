//go:build !unix

package runner

func processGroup() int { return -1 }

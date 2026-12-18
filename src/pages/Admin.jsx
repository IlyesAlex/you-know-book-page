"use client"

import React, { useState, useEffect, useCallback } from 'react'
import {
  Box,
  Button,
  Heading,
  Input,
  VStack,
  HStack,
  Text,
  Portal,
  Select,
  IconButton,
  createListCollection,
  Stack,
  Flex
} from '@chakra-ui/react'
import { FaChevronLeft, FaChevronRight, FaTimes } from 'react-icons/fa'
import { format } from 'date-fns'
import { pollSession } from '../api/polls'
import { supabase } from '../api/supabaseClient'
import MeetingTime from '../components/Dashboard/MeetingTime'
import PollResults from '../components/Dashboard/PollResults'

export default function Admin() {
  const TIE_SENTINEL = 'all tie'
  const NEXT_ROUND_SENTINEL = 'next round'

  // Books & meeting form
  const [books, setBooks] = useState([])
  const [selectedBooks, setSelectedBooks] = useState([])
  const [location, setLocation] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [success, setSuccess] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  // Meetings list & carousel indices
  const [meetings, setMeetings] = useState([])
  const [upcomingIndex, setUpcomingIndex] = useState(0)
  const [pastIndex, setPastIndex] = useState(0)

  // Voting (past‐meeting vote process)
  const [openPoll, setOpenPoll] = useState(null)
  const [voteSuccess, setVoteSuccess] = useState('')
  const [voteError, setVoteError] = useState('')
  const [workflowBusy, setWorkflowBusy] = useState(false)
  const [meetingError, setMeetingError] = useState('')
  const [attendance, setAttendance] = useState(null)
  const [members, setMembers] = useState([])
  const [stopError, setStopError] = useState('')

  // History‐view UI
  const [showHistory, setShowHistory] = useState(false)
  const [historyIndex, setHistoryIndex] = useState(0)
  const [roundsList, setRoundsList] = useState([])
  const openRound = roundsList.find(r => r?.status === 'open') || null

  // Results overlay
  const [showResults, setShowResults] = useState(false)
  const [finalResult, setFinalResult] = useState(null)

  // Filter
  const [usedBookIds, setUsedBookIds] = useState([])

  // load rounds
  async function loadRounds() {
    const [openRes, closedRes] = await Promise.all([
      supabase
        .from('date_selection_rounds')
        .select('*')
        .match({ status: 'open' })
        .single(),
      supabase
        .from('date_selection_rounds')
        .select('*')
        .match({ status: 'closed' })
        .order('created_at',{ ascending:false }),
    ])
    const list = []
    if (openRes.data) list.push(openRes.data)
    if (Array.isArray(closedRes.data)) list.push(...closedRes.data)
    setRoundsList(list)
    setHistoryIndex(0)
  }

  const fetchMeetings = useCallback(async () => {
    const { data, error } = await supabase
      .from('meetings')
      .select('id, location, date, time, is_active, attendees, books(id, author, title)')
      .order('date', { ascending: false })
      .order('time', { ascending: false })
      .order('id', { ascending: false })
    if (!error && data) {
      setMeetings(data);
      // grab all the book-IDs in use
      const ids = data
        .map(m => m.books?.id)
        .filter(Boolean);
      setUsedBookIds(ids);
      return ids;
    }
    return [];
  }, [])

  // Filter books
  const fetchAvailableBooks = useCallback(async (excludedIds = usedBookIds) => {
    let query = supabase
      .from('books')
      .select('id, title, author')
      .eq('is_selected', false);

    if (excludedIds.length > 0) {
      // Supabase JS client accepts an array for an “in” filter
      query = query.not('id', 'in', excludedIds);
    }

    const { data, error } = await query;
    if (!error) {
      setBooks(data || []);
    }
  }, [usedBookIds])

  useEffect(() => {
    async function init() {
      await fetchMeetings();
      await loadRounds();
    }
    init();
  }, [fetchMeetings]);

  useEffect(() => {
    fetchAvailableBooks(usedBookIds)
  }, [fetchAvailableBooks, usedBookIds]);

  // Cancel message timers
  useEffect(() => { if (success) setTimeout(() => setSuccess(''), 3000) }, [success])
  useEffect(() => {
    if (voteSuccess || voteError) {
      setTimeout(() => {
        setVoteSuccess('')
        setVoteError('')
      }, 3000)
    }
  }, [voteSuccess, voteError])

  // Load any open poll (pick the newest if multiple exist by accident)
  useEffect(() => {
    if (workflowBusy) return
    let cancelled = false
    async function loadOpenPoll() {
      const { data, error } = await supabase
        .from('polls')
        .select('id, round, tally, past_meeting_id, winner, created_at, session_id')
        .eq('status', 'open')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (!cancelled && !error) setOpenPoll(data)
    }
    loadOpenPoll()
    const timer = setInterval(loadOpenPoll, 3000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [workflowBusy])


  // Book select helper
  const bookCollection = createListCollection({
    items: books.map(b => ({
      label: `${b.title} – ${b.author}`,
      value: b.id
    }))
  })

  // Meeting creation
  const handleSubmit = async () => {
    setSuccess(''); setErrorMsg('')
    if (!selectedBooks[0] || !location || !date || !time) {
      setErrorMsg('❌ Töltsd ki az összes mezőt!')
      return
    }
    const today0 = new Date().setHours(0,0,0,0)
    const isActive = new Date(date).setHours(0,0,0,0) > today0
    const { error: meetErr } = await supabase
      .from('meetings')
      .insert([{
        book_id: selectedBooks[0],
        location, date, time,
        notes: [],
        is_active: isActive
      }])
    if (meetErr) {
      setErrorMsg('❌ Az esemény elkészítése meghiúsult: ' + meetErr.message)
      return
    }
    await supabase
      .from('books')
      .update({ is_selected: true })
      .eq('id', selectedBooks[0])
    setSuccess('✅ Kész az esemény!')
    const ids = await fetchMeetings()
    await fetchAvailableBooks(ids)
    setSelectedBooks([])
    setLocation('')
    setDate('')
    setTime('')
    setUpcomingIndex(0)
    setPastIndex(0)
  }

  const handleForceUpcomingBook = async () => {
    setSuccess('')
    setErrorMsg('')

    const bookId = selectedBooks[0]
    if (!bookId) {
      setErrorMsg('❌ Válassz egy könyvet!')
      return
    }

    const past = meetings
      .filter(m => !m.is_active)
      .sort((a,b) => new Date(b.date) - new Date(a.date))

    if (!past.length) {
      setErrorMsg('❌ Nincs korábbi esemény, amihez az eredményt kötni lehetne.')
      return
    }

    const { data: openPolls, error: openErr } = await supabase
      .from('polls')
      .select('id')
      .eq('status', 'open')

    if (openErr) {
      setErrorMsg('❌ Nem sikerült ellenőrizni a szavazást: ' + openErr.message)
      return
    }

    const openPollIds = (openPolls || []).map(p => p.id)

    if (openPollIds.length) {
      const { data: closed, error: closeErr } = await supabase
        .from('polls')
        .update({
          status: 'complete',
          winner: bookId,
          tally: {},
        })
        .in('id', openPollIds)
        .eq('status', 'open')
        .select('id')

      if (closeErr || !closed?.length) {
        setErrorMsg('❌ A nyitott szavazás lezárása sikertelen: ' + (closeErr?.message || ''))
        return
      }
    } else {
      const { error: insertErr } = await supabase
        .from('polls')
        .insert([{
          past_meeting_id: past[0].id,
          round: 1,
          status: 'complete',
          winner: bookId,
          tally: {},
        }])

      if (insertErr) {
        setErrorMsg('❌ A könyv kijelölése sikertelen: ' + insertErr.message)
        return
      }
    }

    setOpenPoll(null)
    setShowResults(false)
    setFinalResult(null)
    setSuccess('✅ Ez lesz a következő könyv.')
  }

  // Voting on past meeting
  const handleStartVote = async () => {
    setVoteSuccess(''); setVoteError('')
    const past = meetings
      .filter(m => !m.is_active)
      .sort((a,b) => new Date(b.date) - new Date(a.date))
    if (!past.length) {
      setVoteError('❌ Nincs korábbi esemény')
      return
    }
    if (openPoll || workflowBusy || upcoming.length || !past[0].attendees?.length) return
    setWorkflowBusy(true)
    setStopError('')
    const lastPastId = past[0].id
    const { data, error } = await supabase
      .from('polls')
      .insert([{ past_meeting_id: lastPastId, status: 'open', round: 1, session_id: crypto.randomUUID() }])
      .select('id, round, tally, past_meeting_id, session_id')
      .single()
    setWorkflowBusy(false)
    if (error) setVoteError('❌ ' + error.message)
    else {
      setVoteSuccess('✅ Szavazás indítva!')
      setOpenPoll(data)
    }
  }

  // Stop voting
  async function handleStopVoting() {
    if (!openPoll || workflowBusy) return
    setWorkflowBusy(true)
    setStopError('')
    const { error } = await supabase
      .from('polls')
      .update({ status: 'interrupted' })
      .eq('id', openPoll.id)
      .eq('status', 'open')
      .select('id')
      .single()
    setWorkflowBusy(false)
    if (error) {
      setStopError('❌ Szavazás leállítása sikertelen: ' + error.message)
      return
    }
    setOpenPoll(null)
    setShowResults(false)
    setFinalResult(null)
    setSelectedBooks([])
    setVoteSuccess('')
    setVoteError('')
  }

  // Date‐selection controls
  async function startDateSelection() {
    const { data: latest, error: latestErr } = await supabase
      .from('meetings')
      .select('date')
      .order('date',{ ascending:false })
      .limit(1)
      .single()
    if (latestErr || !latest) {
      console.error('Could not load latest meeting:', latestErr)
      return
    }
    const m = new Date(latest.date)
    let year = m.getFullYear()
    let month = m.getMonth() + 1 + 2
    if (month > 12) { month -= 12; year += 1 }
    const { error } = await supabase
      .from('date_selection_rounds')
      .insert({ status:'open', year, month })
      .single()
    if (error) {
      console.error('Failed to start date selection:', error)
      return
    }
    await loadRounds()
  }

  async function stopDateSelection() {
  if (!openRound) return

  // fetch all choices for this round
  const { data: choicesData, error: fetchError } = await supabase
    .from('date_selection_choices')
    .select('selected_date')
    .eq('round_id', openRound.id)

  if (fetchError) {
    console.error('Could not load selections:', fetchError)
    return
  }

  // make sure we always have an array
  const choices = choicesData || []

  // tally counts in JS
  const counts = choices.reduce((acc, { selected_date }) => {
    acc[selected_date] = (acc[selected_date] || 0) + 1
    return acc
  }, {})

  // sort dates by descending count and take top 3
  const top3 = Object.entries(counts)
    .sort(([,a], [,b]) => b - a)
    .slice(0, 3)
    .map(([date]) => date)

  // close the round
  const { data: updatedRound, error } = await supabase
    .from('date_selection_rounds')
    .update({
      status: 'closed',
      closed_at: new Date(),
      top_dates: top3,
    })
    .eq('id', openRound.id)
    .single()

  if (error) {
    console.error('Failed to close date selection:', error)
    return
  }

  // update local list
  setRoundsList(prev => {
    const [, ...remaining] = prev
    return [...remaining, updatedRound]
  })

  await loadRounds()
}

  // Carousels
  const upcoming = meetings
    .filter(m => m.is_active)
    .sort((a,b) => new Date(a.date) - new Date(b.date))
  const past = meetings
    .filter(m => !m.is_active)
    .sort((a,b) => new Date(b.date) - new Date(a.date))
  const prevUpcoming = () => upcomingIndex > 0 && setUpcomingIndex(upcomingIndex - 1)
  const nextUpcoming = () => upcomingIndex < upcoming.length - 1 && setUpcomingIndex(upcomingIndex + 1)
  const prevPast = () => pastIndex < past.length - 1 && setPastIndex(pastIndex + 1)
  const nextPast = () => pastIndex > 0 && setPastIndex(pastIndex - 1)
  const editAttendance = async meeting => {
    const { data, error } = await supabase.from('users')
      .select('id, display_name').order('display_name')
    if (error) setMeetingError(error.message)
    else {
      setMembers(data || [])
      setAttendance({ id: meeting.id, ids: meeting.attendees || [] })
    }
  }

  const changeMeeting = async (meeting, reopen) => {
    if (workflowBusy || (reopen && openPoll)) return
    setWorkflowBusy(true)
    setMeetingError('')
    const updates = { is_active: reopen }
    if (!reopen && attendance?.id === meeting.id) updates.attendees = attendance.ids
    const { error } = await supabase.from('meetings')
      .update(updates)
      .eq('id', meeting.id)
      .eq('is_active', !reopen)
      .select('id')
      .single()

    if (error) {
      setMeetingError(error.message)
    } else {
      await fetchMeetings()
      setUpcomingIndex(0)
      setPastIndex(0)
      setAttendance(null)
      if (reopen) await editAttendance(meeting)
    }
    setWorkflowBusy(false)
  }

  // Finalizer for PollResults
  async function finalizeRound() {
    try {
      if (!openPoll || workflowBusy) return;
      setWorkflowBusy(true);

      // 1) Close the current poll row first (no winner yet)
      const { error: closeError } = await supabase
        .from('polls')
        .update({ status: 'complete' })
        .eq('id', openPoll.id)
        .eq('status', 'open')
        .select('id')
        .single();
      if (closeError) throw closeError;

      // 2) Read the row we just closed
      const { data: cur, error: curErr } = await supabase
        .from('polls')
        .select('id, past_meeting_id, round, tally, created_at')
        .eq('id', openPoll.id)
        .single();
      if (curErr) throw curErr;

      // 3) Pull completed rounds for this meeting up to this round (newest first)
      const { data: rowsRaw, error: rowsErr } = await pollSession(supabase
        .from('polls')
        .select('id, winner, tally, created_at, round')
        .eq('past_meeting_id', cur.past_meeting_id)
        .lte('round', cur.round)
        .eq('status', 'complete'), openPoll.session_id)
        .order('created_at', { ascending: false });
      if (rowsErr) throw rowsErr;

      const rows = rowsRaw || [];
      if (!rows.length) throw new Error('No completed rounds found to finalize.');

      // 4) Build the "segment": current + immediately-preceding "all tie" rounds
      const segment = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (i === 0) { segment.push(r); continue; }
        if (r.winner === TIE_SENTINEL) segment.push(r);
        else break;
      }

      // helper: rebuild a tally from votes if it's missing
      async function ensureTally(pollRow) {
        const t = pollRow.tally || {};
        if (Object.keys(t).length > 0) return t;
        const { data: vs, error: vErr } = await supabase
          .from('votes')
          .select('user_id, book_id')
          .eq('poll_id', pollRow.id);
        if (vErr) throw vErr;
        return (vs || []).reduce((acc, { user_id, book_id }) => {
          acc[user_id] = book_id;
          return acc;
        }, {});
      }

      // 5) Counts across the whole segment
      const counts = {};
      let total = 0;
      for (const r of segment) {
        const t = await ensureTally(r);
        Object.values(t).forEach(bid => {
          counts[bid] = (counts[bid] || 0) + 1;
          total += 1;
        });
      }

      // Safety: if somehow no votes, mark all tie and open next
      if (total === 0) {
        await supabase.from('polls').update({ winner: TIE_SENTINEL }).eq('id', cur.id);
        await supabase.from('polls').insert([{
          past_meeting_id: cur.past_meeting_id,
          round: (cur.round || 1) + 1,
          session_id: openPoll.session_id,
          status: 'open',
          tally: {}
        }]);
        const { data: nextOpen } = await supabase
          .from('polls')
          .select('id, round, tally, past_meeting_id, winner, created_at, session_id')
          .eq('status', 'open')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        setOpenPoll(nextOpen || null);
        setShowResults(false);
        setFinalResult(null);
        return;
      }

      // 6) NEW all-tie rules
      // Round 1: all voted books have exactly 1 vote this round
      const countsThisRound = Object.values(cur.tally || {}).reduce((m, id) => {
        m[id] = (m[id] || 0) + 1;
        return m;
      }, {});
      let allTie = false;
      if (cur.round === 1) {
        const vals = Object.values(countsThisRound);
        allTie = vals.length > 1 && vals.every(c => c === 1);
      } else {
        // Round >= 2: all books that ENTERED the round have equal SEGMENT totals.
        // We approximate "entered" as every book that appeared in any tally within the segment.
        const entrantIds = new Set();
        for (const r of segment) {
          const t = await ensureTally(r);
          Object.values(t).forEach(bid => entrantIds.add(bid));
        }
        const entrantCounts = [...entrantIds].map(id => counts[id] || 0);
        allTie = entrantCounts.length > 1 && entrantCounts.every(c => c === entrantCounts[0]);
      }

      let winnerValue;
      if (allTie) {
        winnerValue = TIE_SENTINEL;
      } else {
        // decide winner/next round from SEGMENT counts
        const sorted = Object.entries(counts).sort(([,a],[,b]) => b - a);
        const [topId, topCount] = sorted[0];
        const secondCount = sorted[1]?.[1] ?? 0;

        if (topCount * 2 >= total) {
          // >= 50%
          winnerValue = topId;
        } else if (topCount > secondCount) {
          winnerValue = NEXT_ROUND_SENTINEL;
        } else {
          winnerValue = NEXT_ROUND_SENTINEL; // tie for lead but not “all tie”
        }
      }

      // 7) Save winner on the recently closed round
      await supabase.from('polls').update({ winner: winnerValue }).eq('id', cur.id);

      // 8) Open next round only for sentinel outcomes, not for string book IDs.
      if (winnerValue === TIE_SENTINEL || winnerValue === NEXT_ROUND_SENTINEL) {
        await supabase.from('polls').insert([{
          past_meeting_id: cur.past_meeting_id,
          round: (cur.round || 1) + 1,
          session_id: openPoll.session_id,
          status: 'open',
          tally: {}
        }]);
      }

      // 9) Refresh UI
      const { data: nextOpen } = await supabase
        .from('polls')
        .select('id, round, tally, past_meeting_id, winner, created_at, session_id')
        .eq('status', 'open')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      setOpenPoll(nextOpen || null);
      setShowResults(false);
      setFinalResult(null);
    } catch (err) {
      setShowResults(true);
      console.error('finalizeRound error:', err);
    } finally {
      setWorkflowBusy(false);
    }
  }

  return (
    <Box maxW="lg" mx="auto" mt={10} px={{ base:2, md:6 }}>
      <Heading mb={4}>📅 Az esemény elkészítése</Heading>

      {/* PollResults overlay */}
      {showResults && openPoll && (
        <Box
          position="fixed"
          inset={0}
          bg="white"
          zIndex="overlay"
          p={6}
          overflowY="auto"
        >
          <IconButton
            aria-label="Bezár"
            onClick={() => setShowResults(false)}
            position="absolute"
            top="4"
            right="4"
            variant="ghost"
            size="lg"
          >
            <FaTimes/>
          </IconButton>

          <PollResults
            pollId={openPoll.id}
            tally={openPoll.tally}
            onComplete={(pollId, result) => setFinalResult(result)}
          />

          {finalResult && (
            <Flex justify="center" mt={6}>
              {finalResult.type === 'winner' ? (
                <Button colorScheme="green" disabled={workflowBusy} onClick={finalizeRound}>
                  Megvan a győztes!
                </Button>
              ) : (
                <Button colorScheme="orange" disabled={workflowBusy} onClick={finalizeRound}>
                  Szavazzunk még egyszer!
                </Button>
              )}
            </Flex>
          )}
        </Box>
      )}

      {/* Create Meeting Form */}
      <VStack spacing={4} align="stretch">
        <Select.Root
          collection={bookCollection}
          value={selectedBooks}
          onValueChange={e => setSelectedBooks(e.value)}
        >
          <Select.HiddenSelect aria-label="Válassz egy könyvet!" />
          <Select.Label>Válassz egy könyvet!</Select.Label>
          <Select.Control>
            <Select.Trigger onClick={() => fetchAvailableBooks()}>
              <Select.ValueText placeholder="Válassz egy könyvet!" />
            </Select.Trigger>
            <Select.IndicatorGroup>
              <Select.Indicator/>
              <Select.ClearTrigger/>
            </Select.IndicatorGroup>
          </Select.Control>
          <Portal>
            <Select.Positioner>
              <Select.Content>
                {bookCollection.items.map(item => (
                  <Select.Item key={item.value} item={item}>
                    {item.label}
                    <Select.ItemIndicator/>
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Positioner>
          </Portal>
        </Select.Root>
        <Input placeholder="Helyszín" value={location} onChange={e => setLocation(e.target.value)} />
        <Input type="date" value={date} onChange={e => setDate(e.target.value)} />
        <Input type="time" value={time} onChange={e => setTime(e.target.value)} />
        <Button colorScheme="blue" onClick={handleSubmit}>
          Esemény elkészítése
        </Button>
        <Button variant="outline" colorScheme="teal" disabled={workflowBusy} onClick={handleForceUpcomingBook}>
          Következő könyv kijelölése
        </Button>
        {success && <Text color="green.500">{success}</Text>}
        {errorMsg && <Text color="red.500">{errorMsg}</Text>}
      </VStack>

      {/* Upcoming Meetings */}
      <Heading size="md" mt={8} mb={4}>Közelgő esemény</Heading>
      {upcoming.length > 0 ? (
        <HStack>
          {upcoming.length > 1 && (
            <IconButton
              onClick={prevUpcoming}
              disabled={upcomingIndex === 0}
              aria-label="Régebbi közelgők"
            >
              <FaChevronLeft size={24}/>
            </IconButton>
          )}
          <Box
            key={upcoming[upcomingIndex].id}
            position="relative"
            p={3}
            border="1px solid"
            borderColor="gray.200"
            borderRadius="md"
            flex="1"
          >
            <Text fontWeight="bold">{upcoming[upcomingIndex].books.title}</Text>
            <Text fontSize="sm">{upcoming[upcomingIndex].books.author}</Text>
            <Text fontSize="sm">
              {upcoming[upcomingIndex].date} @ {upcoming[upcomingIndex].time}
            </Text>
            <Text fontSize="sm" color="gray.600">
              Helyszín: {upcoming[upcomingIndex].location}
            </Text>
            {attendance?.id === upcoming[upcomingIndex].id ? (
              <fieldset disabled={workflowBusy}>
                <legend>A szavazás résztvevői</legend>
                {[...members, ...attendance.ids.filter(id => !members.some(member => member.id === id))
                  .map(id => ({ id, display_name: id }))].map(member => (
                  <Box as="label" display="block" key={member.id}>
                    <input type="checkbox" checked={attendance.ids.includes(member.id)}
                      onChange={event => {
                        const checked = event.target.checked
                        setAttendance(current => ({
                          ...current,
                          ids: checked ? [...current.ids, member.id] : current.ids.filter(id => id !== member.id),
                        }))
                      }} />{' '}{member.display_name}
                  </Box>
                ))}
              </fieldset>
            ) : (
              <Button mt={3} mr={2} size="sm" variant="outline" disabled={workflowBusy}
                onClick={() => editAttendance(upcoming[upcomingIndex])}>
                Résztvevők szerkesztése
              </Button>
            )}
            <Button
              mt={3}
              size="sm"
              colorScheme="red"
              disabled={workflowBusy}
              onClick={() => changeMeeting(upcoming[upcomingIndex], false)}
            >
              Esemény lezárása
            </Button>
          </Box>
          {upcoming.length > 1 && (
            <IconButton
              onClick={nextUpcoming}
              disabled={upcomingIndex === upcoming.length - 1}
              aria-label="Újabb közelgők"
            >
              <FaChevronRight size={24}/>
            </IconButton>
          )}
        </HStack>
      ) : (
        <Text>Nincs közelgő esemény.</Text>
      )}

      {/* Voting Controls */}
      {(upcoming.length === 0 || openPoll) && (
        <Box textAlign="center" mt={6}>
          {!openPoll ? (
            <>
              <Button colorScheme="teal" disabled={workflowBusy || !past.length || !past[0].attendees?.length} onClick={handleStartVote}>
                Szavazás indítása
              </Button>
              {past.length > 0 && !past[0].attendees?.length && (
                <Text mt={2}>A szavazáshoz adj résztvevőket az utolsó eseményhez.</Text>
              )}
              {voteSuccess && <Text color="green.500" mt={2}>{voteSuccess}</Text>}
              {voteError   && <Text color="red.500"   mt={2}>{voteError}</Text>}
            </>
          ) : (
            <>
              {/* if no tally field yet, it's "in progress" */}
              {!openPoll.tally || Object.keys(openPoll.tally).length === 0 ? (
                <Text color="blue.600" mb={2}>
                  Szavazás folyamatban…
                </Text>
              ) : (
                <Text color="purple.600" mb={2}>
                  Vége az {openPoll.round}. körnek
                </Text>
              )}

              <HStack justify="center" spacing={4}>
                <Button variant="subtle" colorPalette="gray" disabled={workflowBusy} onClick={handleStopVoting}>
                  Szavazás leállítása
                </Button>
                {/* Only show "Eredményhirdetés" once tally exists */}
                {openPoll.tally && Object.keys(openPoll.tally).length > 0 && (
                  <Button colorScheme="teal" onClick={() => setShowResults(true)}>
                    Eredményhirdetés
                  </Button>
                )}
              </HStack>

              {stopError   && <Text color="red.500"   mt={2}>{stopError}</Text>}
            </>
          )}
        </Box>
      )}

      {/* Date‐selection controls */}
      {upcoming.length === 0 && (
        <Stack direction={{ base:'column', md:'row' }} align="center" justify="center" spacing={4} mt={6}>
          {!openRound ? (
            <Button w="200px" colorScheme="teal" onClick={startDateSelection}>
              Dátum választás indítása
            </Button>
          ) : (
            <Button w="200px" colorScheme="red" onClick={stopDateSelection}>
              Dátum választás leállítása
            </Button>
          )}
          {roundsList.length > 0 && (
            <Button w="200px" variant="outline" onClick={() => setShowHistory(true)}>
              Korábbi dátum választások
            </Button>
          )}
        </Stack>
      )}

      {/* History overlay */}
      {showHistory && roundsList.length > 0 && (
        <Box
          position="fixed"
          inset={0}
          bg="white"
          zIndex="overlay"
          p={6}
          overflowY="auto"
        >
          <IconButton
            aria-label="Bezár"
            onClick={() => setShowHistory(false)}
            position="absolute"
            top="4"
            left="4"
            variant="ghost"
            size="lg"
          >
            <FaTimes/>
          </IconButton>

          <HStack justify="center" spacing={4} mb={4}>
            <IconButton
              aria-label="Korábbi kör"
              onClick={() => setHistoryIndex(i => Math.min(i+1, roundsList.length-1))}
              disabled={historyIndex >= roundsList.length-1}
            >
              <FaChevronLeft/>
            </IconButton>
            <Text fontSize="lg" fontWeight="bold">
              {format(new Date(roundsList[historyIndex].created_at), 'yyyy-MM-dd')} ({roundsList[historyIndex].status})
            </Text>
            <IconButton
              aria-label="Újabb kör"
              onClick={() => setHistoryIndex(i => Math.max(i-1, 0))}
              disabled={historyIndex <= 0}
            >
              <FaChevronRight/>
            </IconButton>
          </HStack>

          <MeetingTime
            key={roundsList[historyIndex].id}
            roundId={roundsList[historyIndex].id}
            readOnly={true}
          />
        </Box>
      )}

      {meetingError && <Text role="alert" color="red.500" mt={4}>{meetingError}</Text>}

      {/* Past Meetings carousel */}
      <Heading size="md" mt={8} mb={4}>Korábbi események</Heading>
      {past.length > 0 ? (
        <HStack>
          {past.length > 1 && (
            <IconButton
              onClick={prevPast}
              disabled={pastIndex >= past.length-1}
              aria-label="Régebbiek"
            >
              <FaChevronLeft size={24}/>
            </IconButton>
          )}
          <Box
            key={past[pastIndex].id}
            position="relative"
            p={3}
            border="1px solid"
            borderColor="gray.200"
            borderRadius="md"
            flex="1"
          >
            <Text fontWeight="bold">{past[pastIndex].books.title}</Text>
            <Text fontSize="sm">{past[pastIndex].books.author}</Text>
            <Text fontSize="sm">
              {past[pastIndex].date} @ {past[pastIndex].time}
            </Text>
            <Text fontSize="sm" color="gray.600">
              Helyszín: {past[pastIndex].location}
            </Text>
            {pastIndex === 0 && (
              <Button
                position="absolute"
                right="16px"
                top="50%"
                transform="translateY(-50%)"
                size="sm"
                colorScheme="green"
                disabled={workflowBusy || !!openPoll}
                onClick={() => changeMeeting(past[pastIndex], true)}
              >
                Esemény újranyitása
              </Button>
            )}
          </Box>
          {past.length > 1 && (
            <IconButton
              onClick={nextPast}
              disabled={pastIndex === 0}
              aria-label="Újabbak"
            >
              <FaChevronRight size={24}/>
            </IconButton>
          )}
        </HStack>
      ) : (
        <Text>Nem voltak korábbi események.</Text>
      )}
    </Box>
  )
}

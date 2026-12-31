% Reasoner over the discourse structures (DRSs) that Attempto's APE parser produces.
% Facts are stored with the numbers of the ACE sentences they came from, so every
% answer can show the sentences behind it.
:- module(reason, [kb_clear/0, kb_word/2, kb_add/4, kb_close/1, kb_ask/2, kb_triples/1]).
:- use_module('ape/parser/ace_to_drs').
:- use_module('ape/lexicon/ulex').
:- use_module('ape/logger/error_logger').
:- use_module(library(lists)).
:- use_module(library(apply)).

:- dynamic obj/3, rel/4, act/4, prop/3, val/3, same/2, rule/3, raw/2, cache/2.

kb_clear :- maplist(retractall, [obj(_,_,_), rel(_,_,_,_), act(_,_,_,_), prop(_,_,_), val(_,_,_), same(_,_), rule(_,_,_), raw(_,_)]).

kb_word(Kind, W) :- atom_string(A, W), word_entries(Kind, A, Es), forall(member(E, Es), (known(E) -> true ; ulex:add_lexicon_entry(E))), retractall(cache(_, error(_))).
known(E) :- catch(ulex:E, _, fail).
word_entries("noun", A, [noun_sg(A,A,neutr), noun_pl(P,A,neutr)]) :- plural(A, P).
word_entries("unit", A, [mn_sg(A,A), mn_pl(A,A)]).
word_entries("adjective", A, [adj_itr(A,A)]).
plural(A, P) :- ( sub_atom(A,_,1,0,y), sub_atom(A,B,1,_,_), B > 0, atom_length(A,L), K is L-2, sub_atom(A,K,1,_,V), \+ memberchk(V,[a,e,o,u]) -> L1 is L-1, sub_atom(A,0,L1,_,S), atom_concat(S,ies,P)
              ; ( member(E,[s,x,ch,sh]), sub_atom(A,_,_,0,E) ) -> atom_concat(A,es,P)
              ; atom_concat(A,s,P) ), !.

% kb_add(+Text, +Id, -Status, -Message): Status is ok | error | question
kb_add(Text, Id, Status, Msg) :-
    parse(Text, R),
    ( R = drs(D) ->
        ( D = drs(_, Cs), member(C, Cs), nonvar(C), C = question(_) -> Status = "question", Msg = ""
        ; assertz(raw(Id, D)), Status = "ok", Msg = "" )
    ; R = error(Msg), Status = "error" ).

parse(Text, R) :- cache(Text, R0), !, copy_term(R0, R).
parse(Text, R) :-
    catch(acetext_to_drs(Text, on, on, _, _, D, Ms, _), E, (term_string(E, S), D = drs([],[]), Ms = [message(error,x,x,S,"")])),
    ( member(message(error,_,_,What,Why), Ms) -> format(string(M), "~w ~w", [What, Why]), R = error(M)
    ; D = drs([],[]) -> R = error("This is not a complete ACE sentence.")
    ; R = drs(D) ),
    assertz(cache(Text, R)), !.

% 
% ---- loading -------------------------------------------------------------
kb_close(Count) :-
    maplist(retractall, [obj(_,_,_), rel(_,_,_,_), act(_,_,_,_), prop(_,_,_), val(_,_,_), same(_,_), rule(_,_,_)]),
    forall((raw(_, drs(_, [predicate(_,be,named(A),named(B))-_])), A \== B, canon(A, CA), canon(B, CB), CA \== CB), assertz(same(CA, CB))),
    forall(raw(Id, D), load(Id, D)),
    close_rules,
    aggregate_all(count, any_fact, Count).
any_fact :- obj(_,_,_) ; rel(_,_,_,_) ; act(_,_,_,_) ; prop(_,_,_) ; val(_,_,_).

canon(A, C) :- same(A, B), !, canon(B, C).
canon(A, A).

canon_term(T, T) :- var(T), !.
canon_term(named(A), named(C)) :- !, canon(A, C).
canon_term(T, U) :- compound(T), !, T =.. [F|As], maplist(canon_term, As, Bs), U =.. [F|Bs].
canon_term(T, T).

load(Id, D0) :-
    canon_term(D0, drs(_, Cs)),
    partition(is_rule, Cs, Rules, Facts),
    forall(member(L => R, Rules), assertz(rule(Id, L, R))),
    assert_conds(Facts, [Id], sk(Id), _).

is_rule(_ => _).
is_be(C) :- nonvar(C), functor(C, predicate, 4), arg(2, C, be).
event_of(Cs, V) :- event_var(V, Cs).
name_var(Base, V, N, N1) :- V = sk(Base,N), N1 is N+1.
negative_rule(r(_,drs(_,C),_)) :- member(X, C), strip(X, Y), nonvar(Y), Y = -(_), !.
add_head(h(Id,Cs,Src,Key), N0, N) :- sort(Src, S1), assert_conds(Cs, S1, rule(Id,Key), X), ( X == true -> N = true ; N = N0 ).
row(Ts-S, _{values:Ts, proof:S}).

strip(X, Y) :- nonvar(X), X = (Z-T), T = _/_, !, Y = Z.
strip(X, X).

% Asserts a conjunction. "X is a N of Y" keeps N as its own node with X as value, so
% that one name can play different parts in different records.
assert_conds(Cs0, Src, Base, New) :-
    maplist(strip, Cs0, Cs),
    partition(is_be, Cs, Bes, Rest),
    foldl(link(Rest), Bes, [], Vals),
    term_variables(Cs-Vals, Vs0),
    exclude(event_of(Cs), Vs0, Vs),
    foldl(name_var(Base), Vs, 1, _),
    findall(F, ( member(C, Rest), fact(C, F) ; member(v(X,Y), Vals), F = val(X,Y)
               ; member(v(X,Y), Vals), member(object(X,N,_,_,_,_), Rest), Y = named(_), F = obj(N,Y) ), Fs),
    foldl(put(Src), Fs, false, New).
event_var(V, Cs) :- member(predicate(E,_,_), Cs), E == V, !.
event_var(V, Cs) :- member(predicate(E,_,_,_), Cs), E == V, !.
event_var(V, Cs) :- member(predicate(E,_,_,_,_), Cs), E == V, !.

link(Rest, predicate(_,be,A,B), Vs0, Vs) :-
    ( var(B), has_of(B, Rest) -> Vs = [v(B,A)|Vs0]
    ; var(A), has_of(A, Rest) -> Vs = [v(A,B)|Vs0]
    ; var(B) -> B = A, Vs = Vs0
    ; var(A) -> A = B, Vs = Vs0
    ; A == B -> Vs = Vs0
    ; Vs = [v(A,B)|Vs0] ).
has_of(V, Rest) :- member(relation(X,of,_), Rest), X == V, !.

fact(object(X,N,_,_,_,_), obj(N,X)).
fact(relation(X,P,Y), rel(P,X,Y)).
fact(predicate(_,have,X,Y), rel(of,Y,X)) :- !.
fact(predicate(_,V,X,Y), act(V,A,B)) :- deref(X, A), deref(Y, B).
fact(predicate(_,V,X), act(V,A,none)) :- deref(X, A).
fact(property(X,P,_), prop(P,A)) :- deref(X, A).

put(Src, F, N0, N) :- F =.. L, append(L, [_], L1), G =.. L1, ( ground(F), G -> N = N0 ; append(L, [Src], L2), H =.. L2, assertz(H), N = true ).

% ---- rules: forward chaining, negation in a later pass --------------------
close_rules :-
    findall(r(I,L,R), rule(I,L,R), All),
    partition(negative_rule, All, Neg, Pos),
    fix(Pos, 0), once_through(Neg), fix(Pos, 0).
fix(_, 25) :- !.
fix(Rs, K) :- run_rules(Rs, New), ( New == true -> K1 is K+1, fix(Rs, K1) ; true ).
once_through(Rs) :- forall(member(R, Rs), run_rules([R], _)).
run_rules(Rs, New) :-
    findall(h(Id,Cs,Src,Key), ( member(r(Id,drs(_,L),drs(_,Cs)), Rs), solve(L, [Id], Src), term_variables(L, _), term_to_atom(Cs, Key), \+ holds(Cs) ), Hs0),
    sort(4, @<, Hs0, Hs),
    foldl(add_head, Hs, false, New).
holds(Cs) :- copy_term(Cs, C2), once(solve(C2, [], _)).

% ---- proving -------------------------------------------------------------
solve(Cs0, P0, P) :- maplist(strip, Cs0, Cs), prove(Cs, P0, P).

prove([], P, P).
prove(Cs, P0, P) :- Cs = [_|_], pick(Cs, C, Rest), step(C, P0, P1), prove(Rest, P1, P).

pick([C], C, []) :- !.
pick(Cs, C, Rest) :- findall(K-I, (nth0(I, Cs, X), cost(X, K)), Ks), keysort(Ks, [_-Best|_]), nth0(Best, Cs, C, Rest).

cost(query(_,_), 0) :- !.
cost(object(X,_,_,_,_,_), K) :- !, ( nonvar(X) -> K = 1 ; K = 50 ).
cost(relation(X,_,Y), K) :- !, two(X, Y, K).
cost(property(X,_,_), K) :- !, ( nonvar(X) -> K = 1 ; K = 20 ).
cost(property(X,_,_,Y), K) :- !, ( nonvar(X), nonvar(Y) -> K = 1 ; K = 300 ).
cost(predicate(_,be,X,Y), K) :- !, ( nonvar(X), nonvar(Y) -> K = 1 ; nonvar(X) -> K = 5 ; Y = named(_) -> K = 4 ; nonvar(Y) -> K = 6 ; K = 200 ).
cost(predicate(_,_,X), K) :- !, ( nonvar(X) -> K = 1 ; K = 30 ).
cost(predicate(_,_,X,Y), K) :- !, two(X, Y, K).
cost(formula(_,_,_), 250) :- !.
cost(_, 500).
two(X, Y, K) :- ( nonvar(X), nonvar(Y) -> K = 1 ; nonvar(X) -> K = 3 ; nonvar(Y) -> K = 3 ; K = 40 ).

% A role node such as "the seller of D" stands for the name it holds.
deref(X, Y) :- nonvar(X), X = sk(_,_), val(X, Y, _), Y = named(_), !.
deref(X, X).
step(query(_,_), P, P).
step(object(X,N,_,_,Op,C), P, Q) :-
    ( number(C), C > 2 -> throw(unsupported("a fixed number of things, such as 'three plots'")) ; true ),
    ( memberchk(Op, [leq,less,exactly]) -> throw(unsupported("'at most', 'less than' or 'exactly'")) ; true ),
    ( memberchk(N, [something,somebody]) -> ( nonvar(X) -> Q = P ; obj(_, X, S), join(S, P, Q) ) ; obj(N, X, S), join(S, P, Q) ).
step(relation(X,R,Y), P, Q) :- rel(R, X, Y, S), join(S, P, Q).
step(property(X,A,D), P, Q) :- ( D == pos -> true ; throw(unsupported("'more' and 'most' without a number")) ), deref(X, D1), prop(A, D1, S), join(S, P, Q).
step(property(X,A,comp_than,Y), P, Q) :- number_of(X, A1, S1), number_of(Y, B1, S2), bigger(A, A1, B1), join(S1, P, P1), join(S2, P1, Q).
step(predicate(_,be,X,Y), P, Q) :- !, is(X, Y, S), join(S, P, Q).
step(predicate(_,have,X,Y), P, Q) :- !, rel(of, Y, X, S), join(S, P, Q).
step(predicate(_,V,X0), P, Q) :- deref(X0, X), act(V, X, none, S), join(S, P, Q).
step(predicate(_,V,X0,Y0), P, Q) :- deref(X0, X), deref(Y0, Y), act(V, X, Y, S), Y \== none, join(S, P, Q).
step(formula(A,Op,B), P, Q) :- number_of(A, X, S1), number_of(B, Y, S2), compare_op(Op, X, Y), join(S1, P, P1), join(S2, P1, Q).
step(-(drs(_,Cs)), P, P) :- \+ solve(Cs, [], _).
step(v(drs(_,A), drs(_,B)), P, Q) :- ( solve(A, P, Q) ; solve(B, P, Q) ).
step(drs(_,A) => drs(_,B), P, P) :- \+ ( solve(A, [], _), \+ solve(B, [], _) ).
step(C, _, _) :- functor(C, F, N), \+ memberchk(F/N, [query/2,object/6,relation/3,property/3,property/4,predicate/3,predicate/4,formula/3,(-)/1,v/2,(=>)/2]), throw(unsupported(F)).

is(X, Y, S) :- nonvar(X), nonvar(Y), !, ( X == Y -> S = [] ; val(X, V, S), eqv(V, Y) -> true ; val(Y, V, S), eqv(V, X) -> true ).
is(X, Y, S) :- nonvar(X), !, ( val(X, Y, S) ; \+ val(X, _, _), Y = X, S = [] ; X = named(_), val(Y, X, S) ).
is(X, Y, S) :- nonvar(Y), !, ( val(X, Y, S) ; Y \= named(_), number_term(Y), val(X, V, S), eqv(V, Y) ; Y = sk(_,_), val(Y, X, S) ; Y = named(_), X = Y, S = [] ; Y = sk(_,_), \+ val(Y, _, _), X = Y, S = [] ).
is(X, X, []).

eqv(A, B) :- A == B, !.
eqv(A, B) :- plain(A, X, U), plain(B, Y, V), X =:= Y, ( U == V ; U == none ; V == none ), !.
number_term(T) :- plain(T, _, _).
plain(int(N), N, none). plain(real(N), N, none). plain(int(N,U), N, U). plain(real(N,U), N, U).
number_of(X, N, S) :- nonvar(X), ( plain(X, N, _) -> S = [] ; val(X, V, S), plain(V, N, _) ).
bigger(A, X, Y) :- ( memberchk(A, [great,greater,large,larger,big,bigger,high,higher,much,more]) -> X > Y ; memberchk(A, [small,smaller,low,lower,little,less]) -> X < Y ; throw(unsupported(A)) ).
compare_op(>, X, Y) :- X > Y.  compare_op(<, X, Y) :- X < Y.  compare_op(>=, X, Y) :- X >= Y.  compare_op(=<, X, Y) :- X =< Y.  compare_op(=, X, Y) :- X =:= Y.
join(S, P, Q) :- append(S, P, Q).

% ---- answers -------------------------------------------------------------
kb_ask(Text, R) :-
    parse(Text, P),
    ( P = error(M) -> R = _{status:"error", message:M}
    ; P = drs(D0), canon_term(D0, drs(_, Cs)),
      ( member(question(drs(_, Q)), Cs) -> catch(answer(Q, R), unsupported(W), (format(string(M), "The reasoner does not handle ~w yet.", [W]), R = _{status:"error", message:M}))
      ; R = _{status:"error", message:"This is a statement, not a question."} ) ).

answer(Q, R) :-
    maplist(strip, Q, Cs),
    asked(Cs, Xs),
    ( Xs == [] ->
        ( once(solve(Cs, [], S)) -> sort(S, S1), R = _{status:"ok", kind:"yesno", yes:true, rows:[_{values:[], proof:S1}]} ; R = _{status:"ok", kind:"yesno", yes:false, rows:[]} )
    ; findall(Ts-S1, (solve(Cs, [], S), sort(S, S1), maplist(show, Xs, Ts)), All),
      keysort(All, Sorted), first_each(Sorted, Rows0),
      maplist(row, Rows0, Rows),
      R = _{status:"ok", kind:"list", rows:Rows} ).
asked([], []).
asked([C|T], Xs) :- ( C = query(X,_) -> Xs = [X|R] ; Xs = R ), asked(T, R).
first_each([], []).
first_each([K-V|T], [K-V|R]) :- drop(K, T, T1), first_each(T1, R).
drop(K, [K2-_|T], R) :- K == K2, !, drop(K, T, R).
drop(_, T, T).

show(X, "?") :- var(X), !.
show(named(A), S) :- !, atom_string(A, S).
show(string(A), S) :- !, format(string(S), "\"~w\"", [A]).
show(T, S) :- plain(T, N, U), !, ( U == none -> format(string(S), "~w", [N]) ; format(string(S), "~w ~w", [N, U]) ).
show(X, S) :- val(X, V, _), !, show(V, S).
show(sk(_,_), "(unnamed)") :- !.
show(X, S) :- term_string(X, S).

% Everything known, as [Thing, Property, Value, Proof], for the table view and filters.
kb_triples(Ts) :-
    findall([X,P,V,S], ( rel(of, N, T, S1), T = named(_), val(N, V0, S2), obj(P0, N, _), show(T, X), atom_string(P0, P), show(V0, V), append(S1, S2, S3), sort(S3, S) ), A),
    findall([X,"type",V,S], ( obj(V0, T, S), T = named(_), show(T, X), atom_string(V0, V) ), B),
    findall([X,"quality",V,S], ( prop(V0, T, S), T = named(_), show(T, X), atom_string(V0, V) ), C),
    append([A,B,C], Ts).

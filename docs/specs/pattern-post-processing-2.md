# Pattern post-processing updates

## Add drop outline to post processing flow
Current post processing allows for the dropping of holes.
Add an option for dropping the outline, keeping the holes.
Also add an option for dropping the label text

Status: merged

## Add extra cuts connecting patterns to outside edges to aid release and Add connectors between surround and pattern
After pattern is cut on my laser cutter, I have to pick up the the paper.  Complex patterns pieces can get caught up in the surrounding waste paper.
Implement 2 post processing flows: 
- disconnect surround
- connect surround

UI - in post-processing editor, simple checkboxes to toggle on / off.  More sophistication later

### Disconnect surround
Draw extra straight-line paths connecting pattern outlines to adjacent pattern outlines.  The goal is to break up the continuous regions of non-pattern paper.  Straight line paths should originate and terminate near the ends of patterns and.  
![alt text](image.png)

### Connect surround
insert gaps in the `outline` path.  locate those gaps in the end segments of pattern bands
gap length should be configurable in terms of mm
there should be 1 gap per end of the band

The goal here is to create small un-cut areas that are easy to manually cut, so that he entire cut page can be lifted off the cutter bed with all pieces remaining connected

Implement it in a way that depends on the following section `Apply functional stroke colors to prepared patterns`.
instead of just inserting the gap, take the gap out of the outline and replace the removed path with the same path, but with a different stroke.  That stroke color will most likely be mapped to the laser skipping the section, but it may also be a lighter cut or a scoreing, disjointed cut

## Apply functional stroke colors to prepared patterns
I use the `Lightburn` app to cut my SVG's
Lightburn defines `cut layers` with particular laser cutter parameters.
See research here: /Users/ben.norrichs/dev/personal/projects/shades/docs/specs/lightburn-export-research.md
We can assign our geometry to those `cut layers` by applying a stroke color to the paths in the prepared download.

We'll have an enumerated list of my predefined lightburn layers, with associated color values
We'll provide an affordance in the post processing to define a mapping of geometry types to those enumerated colors.  Geometry types will need to be identified and tagged as part of the preparation functions

Geometry types:
- pattern holes
- pattern outlines
- page outlines
- pattern label text
- pattern outline gaps (see previous section)
- pattern surround disconnect paths (see previous section)
- page labels (not an implemented feature yet)
- facet boundaries (not an implemented feature yet)


## Page labels
In the post processing editor, provide an interface for specifying page labels
This will be backed by config values
Non-exclusive options:
- page number (checkbox, auto numbered.  Form `${X} of ${Y}`)
- arbitrary text (textbox input)
- config name (checkbox)

Overall format `${arbitrary text} - ${config name} - ${page number}`, built as an array join
Page labels should generally be placed near the bottom right corner of the page, but MUST avoid collision with other geometry


## Lightburn cut file 
Implement an option for downloading files as a lightburn cut file rather than an SVG.
See research here: /Users/ben.norrichs/dev/personal/projects/shades/docs/specs/lightburn-export-research.md

UI:
Add a `post processing` checkbox for `download as lightburn

## Download naming
Downloaded files should be named with the following pattern
```
`${config name OR "untitled"} - ${timestamp}`
```
